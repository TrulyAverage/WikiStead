import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { copyFile, mkdir, open, rename, rm, stat, statfs } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Readable } from 'node:stream'
import { text } from 'node:stream/consumers'
import { s3Store } from './s3-store.ts'

/** Keeps data under paths that WikiStead makes up itself, such as `<wiki>/<id>`. */
export interface FileStore {
  write(path: string, data: Buffer): Promise<void>
  /** Stores a copy of a file on the local disk. */
  writeFile(path: string, source: string): Promise<void>
  /** Rejects with the code `ENOENT` if there is no such file. `end` is the last byte to read. */
  read(path: string, range?: { start: number; end: number }): Promise<Readable>
  /** Null if there is no such file. */
  size(path: string): Promise<number | null>
  /** Does nothing if there is no such file. */
  remove(path: string): Promise<void>
  /** How many bytes still fit, or null if nobody can know. */
  free(): Promise<number | null>
  /** Writes, reads and removes a small file. The error says which setting to look at. */
  check(): Promise<void>
}

export interface S3Options {
  kind: 's3'
  endpoint: URL
  bucket: string
  region: string
  accessKey: string
  secretKey: string
  /** Comes before every path. */
  prefix: string
}
export type StoreOptions = { kind: 'disk'; folder: string } | S3Options

export const openStore = (options: StoreOptions): FileStore => (options.kind === 's3' ? s3Store(options) : diskStore(options.folder))

/** Stores something small and takes it away again. */
export async function tryOut(store: Pick<FileStore, 'write' | 'read' | 'remove'>): Promise<void> {
  const path = `check-${randomUUID()}`
  await store.write(path, Buffer.from(path))
  const found = await text(await store.read(path))
  await store.remove(path)
  if (found !== path) throw new Error('What was read is not what was written.')
}

function diskStore(folder: string): FileStore {
  /** Written under another name first, so that nobody ever reads half a file. */
  async function put(path: string, fill: (part: string) => Promise<void>): Promise<void> {
    const target = join(folder, path)
    await mkdir(dirname(target), { recursive: true })
    await fill(`${target}.part`)
    const file = await open(`${target}.part`, 'r+')
    await file.sync().finally(() => file.close())
    await rename(`${target}.part`, target)
  }

  const store: FileStore = {
    write: (path, data) => put(path, async (part) => {
      const file = await open(part, 'w')
      await file.writeFile(data).finally(() => file.close())
    }),
    writeFile: (path, source) => put(path, (part) => copyFile(source, part)),
    async read(path, range) {
      const stream = createReadStream(join(folder, path), range)
      await new Promise((resolve, reject) => stream.once('open', resolve).once('error', reject))
      return stream
    },
    async size(path) {
      try {
        return (await stat(join(folder, path))).size
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    },
    async remove(path) {
      await Promise.all([rm(join(folder, path), { force: true }), rm(join(folder, `${path}.part`), { force: true })])
    },
    async free() {
      await mkdir(folder, { recursive: true })
      const { bavail, bsize } = await statfs(folder)
      return bavail * bsize
    },
    async check() {
      await tryOut(store).catch((error: Error) => { throw new Error(`Files cannot be stored in the folder that FILES_DIR names: ${error.message}`) })
    },
  }
  return store
}
