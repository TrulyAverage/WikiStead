import type { Readable } from 'node:stream'
import { promisify } from 'node:util'
import { crc32 } from 'node:zlib'
import { type Entry, open, type ZipFile } from 'yauzl'
import { Flaw, Oversize } from './flaws.ts'

/** The text in front of a file's data, without its name. */
const HEADER = 30
const LINE_END = 0x0a

export interface Unzip {
  has(name: string): boolean
  names(): string[]
  /** Size of a file after unpacking. Reading one with another size fails. */
  size(name: string): number
  read(name: string): Promise<Buffer>
  lines(name: string): AsyncGenerator<Buffer>
  close(): void
}

const damaged = () => new Flaw('This is not a ZIP file, or it is damaged.')

/**
 * Opens a ZIP file by somebody else. Only files with names that are `wanted` are looked at. No more is unpacked than
 * the list of contents says, and nothing twice.
 */
export async function unzip(path: string, wanted: (name: string) => boolean, { entries: most, line: longest }: { entries: number; line: number }): Promise<Unzip> {
  const zip = await promisify<string, object, ZipFile>(open)(path, { lazyEntries: true, autoClose: false, strictFileNames: true }).catch((error) => { throw error.code ? error : damaged() })
  try {
    if (zip.entryCount > most) throw new Oversize(`The archive has too many files. It can have ${most.toLocaleString('en-GB')}.`)
    const entries = await list(zip, wanted)
    const stream = async function* (name: string): AsyncGenerator<Buffer> {
      const entry = entries.get(name)
      if (!entry) throw new Flaw(`${name} is missing.`)
      let sum = 0
      let source: Readable | undefined
      try {
        source = await promisify<Entry, Readable>(zip.openReadStream.bind(zip))(entry)
        for await (const chunk of source) {
          sum = crc32(chunk, sum)
          yield chunk
        }
      } catch (error) {
        // Errors of the disk have a code that starts with E. Everything else is about the contents.
        throw error instanceof Error && 'syscall' in error ? error : damaged()
      } finally {
        source?.destroy()
      }
      if (sum !== entry.crc32) throw damaged()
    }
    return {
      has: (name) => entries.has(name),
      names: () => [...entries.keys()],
      size: (name) => entries.get(name)?.uncompressedSize ?? 0,
      async read(name) {
        const chunks: Buffer[] = []
        for await (const chunk of stream(name)) chunks.push(chunk)
        return Buffer.concat(chunks)
      },
      async *lines(name) {
        let start: Buffer[] = []
        let length = 0
        for await (const chunk of stream(name)) {
          let from = 0
          for (let end = chunk.indexOf(LINE_END); end >= 0; end = chunk.indexOf(LINE_END, from)) {
            if (length + end - from > longest) throw new TooLong()
            yield Buffer.concat([...start, chunk.subarray(from, end)])
            start = []
            length = 0
            from = end + 1
          }
          if (from === chunk.length) continue
          start.push(chunk.subarray(from))
          length += chunk.length - from
          if (length > longest) throw new TooLong()
        }
        if (length > 0) yield Buffer.concat(start)
      },
      close: () => zip.close(),
    }
  } catch (error) {
    zip.close()
    throw error
  }
}

export class TooLong extends Error {}

async function list(zip: ZipFile, wanted: (name: string) => boolean): Promise<Map<string, Entry>> {
  const entries = new Map<string, Entry>()
  await new Promise<void>((resolve, reject) => {
    zip.on('entry', (entry: Entry) => {
      const { fileName } = entry
      if (wanted(fileName)) {
        if (entries.has(fileName)) return reject(new Flaw(`${fileName} is in the archive twice.`))
        // The upper half has the kind of file on most systems. 0 means that it is not known.
        const kind = (entry.externalFileAttributes >>> 16) & 0o170000
        if (kind !== 0 && kind !== 0o100000) return reject(new Flaw(`${fileName} is not a file.`))
        // Notes can be long, and nobody reads them.
        Object.assign(entry, { extraFields: [], extraFieldRaw: null, fileCommentRaw: null, fileNameRaw: null, fileComment: '', comment: '' })
        entries.set(fileName, entry)
      }
      zip.readEntry()
    })
    zip.on('end', resolve).on('error', (error) => reject('syscall' in error ? error : damaged()))
    zip.readEntry()
  })
  let end = 0
  for (const entry of [...entries.values()].sort((a, b) => a.relativeOffsetOfLocalHeader - b.relativeOffsetOfLocalHeader)) {
    if (entry.relativeOffsetOfLocalHeader < end) throw damaged()
    end = entry.relativeOffsetOfLocalHeader + HEADER + entry.fileNameLength + entry.compressedSize
  }
  return entries
}
