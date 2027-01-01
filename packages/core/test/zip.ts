import { buffer } from 'node:stream/consumers'
import { promisify } from 'node:util'
import { type Entry, open, type ZipFile } from 'yauzl'

/** Reads a whole archive, with other code than WikiStead uses for it. Names come in the order of the archive. */
export async function readZip(path: string): Promise<Map<string, Buffer>> {
  const zip = await promisify<string, object, ZipFile>(open)(path, { lazyEntries: true })
  const files = new Map<string, Buffer>()
  await new Promise<void>((resolve, reject) => {
    zip.on('entry', (entry: Entry) => zip.openReadStream(entry, (error, stream) => {
      if (error) return reject(error)
      buffer(stream).then((data) => { files.set(entry.fileName, data); zip.readEntry() }, reject)
    })).on('end', resolve).on('error', reject)
    zip.readEntry()
  })
  return files
}

export const json = (files: Map<string, Buffer>, name: string) => JSON.parse(files.get(name)!.toString())
export const lines = (files: Map<string, Buffer>, name: string): any[] => files.get(name)!.toString().split('\n').filter(Boolean).map((line) => JSON.parse(line))
