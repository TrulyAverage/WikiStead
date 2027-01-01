import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe } from './problem.ts'

/** Makes a folder for files that are only needed for a while. Whoever asks for it removes it. */
export const temporaryFolder = (purpose: 'upload' | 'transfer' | 'copy') => mkdtemp(join(tmpdir(), `wikistead-${purpose}-${process.pid}-`))

/**
 * Removes the folders that a server left behind when it was ended. Call this at start, before there are new ones.
 * Folders of other servers on this computer stay as long as those run.
 */
export async function removeLeftFolders(): Promise<void> {
  for (const name of await readdir(tmpdir())) {
    const id = Number(/^wikistead-(?:upload|transfer|copy)-(\d+)-/.exec(name)?.[1])
    if (!id || (id !== process.pid && isRunning(id))) continue
    await rm(join(tmpdir(), name), { recursive: true, force: true }).catch((error) => console.error('A temporary folder could not be removed:', describe(error)))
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
