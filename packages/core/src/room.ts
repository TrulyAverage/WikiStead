import { statfs } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import type { FileStore } from './file-store.ts'
import { Problem } from './problem.ts'

/** What always stays free, because the database is often on the same disk and stops if it cannot write. */
const RESERVE = 1_000_000_000

/** How many bytes fit both into the folder for temporary files and to where files are stored. */
export async function freeSpace(files: FileStore): Promise<number> {
  const { bavail, bsize } = await statfs(tmpdir())
  return Math.min(bavail * bsize, await files.free() ?? Infinity)
}

/** How often an archive is on the disk while it is moved between the temporary folder and the store. */
export const copiesOnDisk = async (files: FileStore): Promise<1 | 2> => (await files.free() === null ? 1 : 2)

export function requireSpace(bytes: number, free: number, task: string): void {
  if (free < bytes + RESERVE) throw new Problem('no-room', `The server does not have enough free space ${task} right now. Tell the people who run this website.`)
}
