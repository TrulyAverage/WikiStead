import { createWriteStream } from 'node:fs'
import { mkdtemp, readdir, rm, statfs } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Busboy } from '@fastify/busboy'
import { describe, Problem } from '@wikistead/core'

/** How many archives can arrive at the same time. */
const AT_ONCE = 2
/** What a form has besides the archive. */
const REST = 1_000_000
const PREFIX = 'wikistead-upload-'

export interface Receiving {
  /** Who sends it. One person can send one archive at a time. */
  person: string
  /** The field with the archive, and the ones that have to come before it. */
  field: string
  needed: string[]
  /** The largest archive, in bytes. */
  most: number
  /** Throws if this must not go on. Called before anything of the archive is read. */
  accept(fields: Record<string, string>): Promise<void>
  /** How many milliseconds may pass without anything arriving. */
  patience?: number
}

export interface Received {
  fields: Record<string, string>
  path: string
  /** Removes the archive. Until then, it takes the place of another one. */
  remove(): Promise<void>
}

const tooLarge = ({ field, most }: Pick<Receiving, 'field' | 'most'>) => new Problem('archive-too-large', `This archive is too large. The limit is ${Math.floor(most / 1_000_000)} MB.`, { field })

const sending = new Set<string>()

/** Reads a form with an archive while it arrives, and writes the archive to a temporary file. */
export async function receive(request: Request, options: Receiving): Promise<Received> {
  const { person } = options
  if (sending.has(person)) throw new Problem('restore-running', 'You are already sending an archive. Wait until that is over.')
  if (sending.size >= AT_ONCE) throw new Problem('busy', 'Other people are sending archives right now. Try again in a few minutes.')
  sending.add(person)
  let folder: string | null = null
  const remove = async () => {
    try {
      if (folder) await rm(folder, { recursive: true, force: true })
    } catch (error) {
      console.error('An upload could not be removed:', describe(error))
    } finally {
      sending.delete(person)
    }
  }
  try {
    const length = Number(request.headers.get('content-length') ?? 0)
    if (length > options.most + REST) throw tooLarge(options)
    const { bavail, bsize } = await statfs(tmpdir())
    if (bavail * bsize < length + 100_000_000) throw new Problem('no-room', 'The server does not have enough free space for this archive right now. Tell the people who run this website.')
    folder = await mkdtemp(join(tmpdir(), `${PREFIX}${process.pid}-`))
    const path = join(folder, 'archive.zip')
    return { fields: await readForm(request, path, options), path, remove }
  } catch (error) {
    await remove()
    throw error
  }
}

async function readForm(request: Request, path: string, { field, needed, most, accept, patience = 60_000 }: Receiving): Promise<Record<string, string>> {
  const wrongForm = () => new Problem('invalid', 'This form is out of date. Reload the page and try again.')
  const noArchive = () => new Problem('invalid', 'Choose an archive.', { field })
  const ended = () => new Problem('upload-ended', 'The archive did not arrive completely. Try again.', { field })

  const type = request.headers.get('content-type') ?? ''
  if (!request.body || !/^multipart\/form-data\s*;.*boundary=/i.test(type)) throw wrongForm()
  const parser = new Busboy({ headers: { 'content-type': type }, limits: { fields: 10, files: 1, fieldNameSize: 100, fieldSize: 2000, fileSize: most, headerPairs: 20 } })

  const fields: Record<string, string> = {}
  let stored: Promise<void> | null = null
  let failure: { error: unknown } | null = null
  let interrupt = (_error: unknown) => {}
  const fail = (error: unknown) => {
    failure ??= { error }
    interrupt(error)
  }
  /** Waits for something, or for the form to fail. Racing against one promise for all of it would keep every part in memory. */
  const orFail = <Value>(work: Promise<Value>) => new Promise<Value>((resolve, reject) => {
    interrupt = reject
    if (failure) reject(failure.error)
    // Always listened to, because a failure nobody hears would end the server.
    work.then(resolve, reject)
  })
  const finished = new Promise<void>((resolve) => parser.once('finish', resolve))

  async function store(name: string, file: Readable, filename: string | undefined): Promise<void> {
    if (name !== field || needed.some((name) => !Object.hasOwn(fields, name))) throw wrongForm()
    if (!filename) throw noArchive()
    await accept(fields)
    const target = createWriteStream(path, { mode: 0o600 })
    await pipeline(file, target)
    if (target.bytesWritten === 0) throw noArchive()
  }

  parser.on('field', (name, value) => { if (needed.includes(name)) fields[name] = value })
  parser.on('file', (name, file, filename) => {
    file.once('limit', () => fail(tooLarge({ field, most })))
    stored = store(name, file, filename)
    stored.catch(fail)
  })
  parser.on('filesLimit', () => fail(new Problem('invalid', 'Send one archive at a time.', { field })))
  parser.on('fieldsLimit', () => fail(wrongForm()))
  // What is wrong with the form itself comes from a connection that ended, because browsers do not make mistakes here.
  parser.on('error', () => fail(ended()))

  // The body is read by hand. It must never be cancelled, because that would close the connection before the person
  // gets the answer.
  const reader = request.body.getReader()
  try {
    let size = 0
    for (;;) {
      const { done, value } = await orFail(inTime(reader.read(), patience, ended))
      if (done) break
      size += value.length
      if (size > most + REST) throw tooLarge({ field, most })
      if (!parser.write(Buffer.from(value.buffer, value.byteOffset, value.length))) {
        await orFail(new Promise<void>((resolve) => parser.once('drain', resolve)))
      }
    }
    parser.end()
    await orFail(finished)
    if (!stored) throw noArchive()
    await orFail(stored)
    return fields
  } catch (error) {
    throw error instanceof Problem ? error : ended()
  } finally {
    parser.destroy()
    reader.releaseLock()
  }
}

/** Waits for the next part of the body. A connection that breaks or stands still is the end of it. */
async function inTime<Value>(work: Promise<Value>, milliseconds: number, ended: () => Problem): Promise<Value> {
  let timer: NodeJS.Timeout | undefined
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(ended()), milliseconds) })])
  } finally {
    clearTimeout(timer)
  }
}

/** Removes uploads that a server left behind when it was ended. Others on this computer may be running. */
export async function removeLeftUploads(): Promise<void> {
  for (const name of await readdir(tmpdir())) {
    const id = new RegExp(`^${PREFIX}(\\d+)-`).exec(name)?.[1]
    if (!id || (Number(id) !== process.pid && isRunning(Number(id)))) continue
    await rm(join(tmpdir(), name), { recursive: true, force: true })
  }
}

function isRunning(id: number): boolean {
  try {
    process.kill(id, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}
