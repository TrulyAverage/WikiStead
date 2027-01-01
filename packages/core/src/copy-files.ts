import { createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { type Database, schema } from '@wikistead/db'
import { sql } from 'drizzle-orm'
import { copyPath } from './file-removal.ts'
import type { FileStore } from './file-store.ts'

const AT_ONCE = 4
const GROUP = 1000

/**
 * Copies everything the database knows of from one place to another. What is there already with the same size is left
 * alone, so this can be stopped and started again.
 */
export async function copyFiles(db: Database, from: FileStore, to: FileStore, progress: (count: { copied: number; there: number }) => void = () => {}): Promise<{ copied: number; there: number; missing: string[] }> {
  const count = { copied: 0, there: 0 }
  const missing: string[] = []
  const folder = await mkdtemp(join(tmpdir(), 'wikistead-copy-'))

  async function copy(path: string, place: string): Promise<void> {
    const size = await from.size(path)
    if (size === null) return void missing.push(path)
    if (await to.size(path) === size) return void count.there++
    await pipeline(await from.read(path), createWriteStream(place))
    await to.writeFile(path, place)
    count.copied++
  }

  try {
    for (let after = ''; ;) {
      const paths = await storedPaths(db, after)
      if (paths.length === 0) break
      after = paths.at(-1)!.path
      const waiting = paths.flatMap(({ path, copy }) => (copy ? [path, copyPath(path)] : [path]))
      await Promise.all(Array.from({ length: AT_ONCE }, async (_, index) => {
        for (let path = waiting.shift(); path; path = waiting.shift()) await copy(path, join(folder, String(index)))
      }))
      progress(count)
    }
  } finally {
    await rm(folder, { recursive: true })
  }
  return { ...count, missing }
}

/** The next files in order of their path, and whether each has a smaller copy beside it. */
const storedPaths = (db: Database, after: string): Promise<{ path: string; copy: boolean }[]> => db.execute<{ path: string; copy: boolean }>(sql`
  select path, bool_or(copy) as copy from (
    select path, page_width is not null as copy from ${schema.fileVersions} where path > ${after}
    union all select file->>'path', file->>'pageWidth' is not null from ${schema.waitingChanges} where file->>'path' > ${after}
    union all select path, false from ${schema.transfers} where path > ${after}
  ) as stored group by path order by path limit ${GROUP}`)
