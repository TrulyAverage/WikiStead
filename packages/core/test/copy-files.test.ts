import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import { schema } from '@wikistead/db'
import { expect, test } from 'vitest'
import { copyFiles } from '../src/copy-files.ts'
import { openStore } from '../src/file-store.ts'
import { createWorld } from './setup.ts'

test('copies what the database knows, goes on after a stop, and names what is missing', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'wikistead-copy-test-'))
  const world = await createWorld()
  const ana = await world.person('ana')
  const wiki = await world.core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })
  const [from, to] = [openStore({ kind: 'disk', folder: join(folder, 'from') }), openStore({ kind: 'disk', folder: join(folder, 'to') })]
  const [file] = await world.db.insert(schema.files).values({ wikiId: wiki.id, name: 'a.png', description: '', version: 1 }).returning()
  const more = { type: 'png', width: 1, height: 1, bytes: 1 }
  const version = { ...more, wikiId: wiki.id, fileId: file!.id, kind: 'upload' as const, authorId: ana.accountId, storedBytes: 1 }
  await world.db.insert(schema.fileVersions).values([
    { ...version, number: 1, path: 'w/1', pageWidth: 9 }, { ...version, number: 2, path: 'w/1' }, { ...version, number: 3, path: 'w/2' }, { ...version, number: 4, path: 'w/3' },
  ])
  const waiting = { ...more, description: '', path: 'w/4', pageWidth: 9, pageHeight: 9 }
  await world.db.insert(schema.waitingChanges).values({ wikiId: wiki.id, authorId: ana.accountId, kind: 'upload', name: 'b.png', file: waiting })
  await world.db.insert(schema.transfers).values({ kind: 'export', status: 'ready', wikiId: wiki.id, address: 'skerry', name: 'Skerry', path: 'archives/1' })
  const all = ['w/1', 'w/1-page', 'w/2', 'w/4', 'w/4-page', 'archives/1']
  for (const path of [...all, 'w/unknown']) await from.write(path, Buffer.from(path))

  // As if it had been stopped in the middle: one file is there, and another one is not what it should be.
  await to.write('w/1', Buffer.from('w/1'))
  await to.write('w/2', Buffer.from('half a file'))
  expect(await copyFiles(world.db, from, to)).toEqual({ copied: 5, there: 1, missing: ['w/3'] })
  for (const path of all) expect(await text(await to.read(path))).toBe(path)
  expect(await to.size('w/unknown')).toBeNull()
  expect(await copyFiles(world.db, from, to)).toEqual({ copied: 0, there: 6, missing: ['w/3'] })
  await world.close()
  await rm(folder, { recursive: true })
})
