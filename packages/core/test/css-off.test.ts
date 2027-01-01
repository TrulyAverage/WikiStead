import { spawnSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { writeArchive } from '../src/archive/write.ts'
import { at, content, createWorld, problem, type World } from './setup.ts'
import { lines, readZip } from './zip.ts'

let world: World
let core: Core
let ana: Actor
let chief: Actor
let wikiId: string
let theme: string
let version: string
beforeEach(async () => {
  world = await createWorld()
  core = world.core
  ana = await world.person('ana')
  chief = { ...await world.person('chief'), operator: true }
  await core.operator.appoint('chief', true)
  wikiId = (await core.wikis.create(ana, { name: 'Skerry', address: 'skerry', preset: 'open' })).id
  const [first] = (await core.themes.list(ana, wikiId)).themes
  theme = first!.id
  await core.themes.publish(ana, wikiId, theme, { values: { bodySize: 20 }, css: 'p { top: 0 }', base: first!.versionId, note: '' })
  version = (await core.themes.list(ana, wikiId)).themes[0]!.versionId
  await core.pages.create(ana, wikiId, at('tide'), content('x'))
})
afterEach(() => world.close())

const look = async () => {
  const found = await core.pages.find(null, wikiId, at('tide'))
  return found.kind === 'page' ? found.page.look : null
}

test('an operator switches the CSS of a wiki off, and only an operator switches it on', async () => {
  expect(await look()).toMatchObject({ css: version, own: true })
  const all = (await core.themes.css(wikiId, version))!
  expect(all).toEqual({ css: expect.stringContaining('top:0'), off: false })

  await expect(core.operator.switchCssOff(ana, wikiId, 'x')).rejects.toEqual(problem('not-allowed'))
  await expect(core.operator.switchCssOff(chief, wikiId, ' ')).rejects.toEqual(problem('invalid', { field: 'reason' }))
  world.pass({ seconds: 1 })
  await core.operator.switchCssOff(chief, wikiId, 'Looks like another website')
  await expect(core.operator.switchCssOff(chief, wikiId, 'x')).rejects.toEqual(problem('already-suspended'))
  await expect(core.operator.switchCssOn(ana, wikiId)).rejects.toEqual(problem('not-allowed'))

  // The colors stay, and an address that someone kept leads to nothing more than them.
  expect(await look()).toMatchObject({ css: version, own: false })
  expect(await core.themes.css(wikiId, version)).toEqual({ css: expect.not.stringContaining('top:0'), off: true })
  expect((await core.themes.css(wikiId, version))!.css).toBe((await core.themes.css(wikiId, version, 'controls'))!.css)
  expect((await core.themes.css(wikiId, version, 'preview'))!.css).not.toContain('top:0')
  expect((await core.themes.choices(ana, wikiId, { category: '', theme: null })).themes[0]!.css).toBe(false)

  const off = { at: expect.any(Date), reason: 'Looks like another website' }
  expect((await core.themes.edit(ana, wikiId, theme)).cssOff).toEqual(off)
  expect(await core.themes.list(ana, wikiId)).toMatchObject({ cssOff: off, themes: [{ css: true }] })
  expect((await core.operator.findWiki(chief, 'skerry')).cssOff).toEqual(off)
  expect((await core.log.list(ana, wikiId, {})).entries[0]).toMatchObject({ actor: 'operator', action: 'css-off', details: { reason: 'Looks like another website' } })
  expect((await core.operator.log(chief, {})).entries[0]).toMatchObject({ action: 'css-off', details: { wiki: 'skerry', reason: 'Looks like another website' } })

  // The switch belongs to this installation, so an archive has the CSS and says nothing of it.
  const folder = await mkdtemp(join(tmpdir(), 'wikistead-css-off-'))
  try {
    await writeArchive(world.context, wikiId, join(folder, 'wiki.zip'))
    const files = await readZip(join(folder, 'wiki.zip'))
    expect(lines(files, 'theme-css.jsonl')).toEqual([{ theme: 1, version: 2, css: 'p { top: 0 }' }])
    expect(files.get('wiki.json')!.toString()).not.toMatch(/another website|cssOff/)
  } finally {
    await rm(folder, { recursive: true })
  }

  // People can go on writing CSS, which counts once it is switched on.
  await core.themes.publish(ana, wikiId, theme, { values: {}, css: 'p { left: 0 }', base: version, note: '' })
  expect(await look()).toMatchObject({ css: null, own: false })
  world.pass({ seconds: 1 })
  await core.operator.switchCssOn(chief, wikiId)
  expect(await look()).toMatchObject({ css: expect.any(String), own: true })
  expect(await core.themes.css(wikiId, version)).toEqual(all)
  expect((await core.log.list(ana, wikiId, {})).entries[0]).toMatchObject({ action: 'css-on' })
})

test('the command line does the same', async () => {
  const run = (...words: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [new URL('../scripts/operator.ts', import.meta.url).pathname, ...words], { env: { ...process.env, DATABASE_URL: world.databaseUrl }, encoding: 'utf8' })
    return [status, (stdout + stderr).trim()]
  }
  expect(run('css-off', 'ana', 'skerry', 'x')).toEqual([1, 'There is no operator named "ana".'])
  expect(run('css-off', 'chief', 'skerry')).toEqual([1, expect.stringContaining('Usage')])
  expect(run('css-off', 'chief', 'skerry', 'Looks', 'wrong')).toEqual([0, 'The CSS of Skerry is switched off.'])
  expect((await core.themes.edit(ana, wikiId, theme)).cssOff).toMatchObject({ reason: 'Looks wrong' })
  expect(run('css-on', 'chief', 'skerry')).toEqual([0, 'The CSS of Skerry counts again.'])
  expect((await look())!.own).toBe(true)
})
