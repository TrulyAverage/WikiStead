import { createReadStream } from 'node:fs'
import { mkdir, open, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Readable } from 'node:stream'

/** Keeps data under paths that WikiStead makes up itself, such as `<wiki>/<id>`. */
export interface FileStore {
  write(path: string, data: Buffer): Promise<void>
  /** Rejects if there is no such file. */
  read(path: string): Promise<Readable>
  /** Does nothing if there is no such file. */
  remove(path: string): Promise<void>
}

export function diskStore(folder: string): FileStore {
  return {
    async write(path, data) {
      const target = join(folder, path)
      await mkdir(dirname(target), { recursive: true })
      // Written under another name first, so that nobody ever reads half a file.
      const file = await open(`${target}.part`, 'w')
      try {
        await file.writeFile(data)
        await file.sync()
      } finally {
        await file.close()
      }
      await rename(`${target}.part`, target)
    },
    async read(path) {
      const stream = createReadStream(join(folder, path))
      await new Promise((resolve, reject) => stream.once('open', resolve).once('error', reject))
      return stream
    },
    async remove(path) {
      await Promise.all([rm(join(folder, path), { force: true }), rm(join(folder, `${path}.part`), { force: true })])
    },
  }
}
