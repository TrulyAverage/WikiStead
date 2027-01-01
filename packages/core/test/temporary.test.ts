import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, test } from 'vitest'
import { removeLeftFolders, temporaryFolder } from '../src/temporary.ts'

test('temporary folders of a server that was ended are removed, and nothing of others', async () => {
  const other = spawn('sleep', ['30'])
  const gone = spawn('true')
  await once(gone, 'exit')
  const mine = await temporaryFolder('transfer')
  expect(basename(mine)).toMatch(new RegExp(`^wikistead-transfer-${process.pid}-`))
  expect((await stat(mine)).mode & 0o077).toBe(0)
  const folders = [`wikistead-upload-${gone.pid}-a`, `wikistead-copy-${gone.pid}-b`, `wikistead-transfer-${other.pid}-c`, 'wikistead-files-notes', `wikistead-other-${gone.pid}-d`]
  for (const name of folders) await mkdir(join(tmpdir(), name))
  await removeLeftFolders()
  const now = await readdir(tmpdir())
  expect([basename(mine), ...folders].map((name) => now.includes(name))).toEqual([false, false, false, true, true, true])
  other.kill()
  for (const name of folders) await rm(join(tmpdir(), name), { recursive: true, force: true })
})
