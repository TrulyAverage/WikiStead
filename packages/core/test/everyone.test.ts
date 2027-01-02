import { createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { afterAll, beforeAll, expect, test } from 'vitest'
import { ZipFile } from 'yazl'
import type { Actor, Core } from '../src/index.ts'
import { build } from './calls.ts'
import { appoint, at, content, createWorld, PASSWORD } from './setup.ts'

const WHO = ['visitor', 'user', 'member', 'trusted', 'moderator', 'admin', 'owner', 'operator', 'blocked', 'suspended', 'closed'] as const
type Who = typeof WHO[number]

interface Ids { wiki: string; page: string; spam: string; vandal: Actor; other: Actor; changes: { id: string; version: number }[]; reports: string[]; revert: string; siteReport: string; otherWiki: string; theme: string; version: string; elementVersion: string }
const ELEMENT = { label: 'Card', about: '', fields: [], code: 'x\n', css: '' }
const [out, no, none, blocked, account, wiki] = ['signed-out', 'not-allowed', 'no-change', 'blocked', 'account-suspended', 'wiki-suspended']
/** What happens for each of `WHO`, in that order. */
const READERS = ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', account, wiki]
const REPORTERS = ['ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', blocked, account, wiki]
const PEOPLE = [out, 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', 'ok', account, wiki]
const MODERATORS = [out, no, no, no, 'ok', 'ok', 'ok', no, blocked, account, wiki]
const ADMINS = [out, no, no, no, no, 'ok', 'ok', no, blocked, account, wiki]
/** Others do not learn that something waits. */
const DECIDERS = [out, none, none, none, 'ok', 'ok', 'ok', none, none, account, wiki]
const WATCHERS = [none, ...DECIDERS.slice(1)]
/** Nobody can withdraw what someone else sent. */
const AUTHORS = [out, none, none, none, none, none, none, none, none, account, wiki]
const OPERATORS = [out, no, no, no, no, no, no, 'ok', no, no, no]

const range = { since: null, until: null }

const CALLS: [string, (string | undefined)[], (core: Core, actor: Actor | null, ids: Ids) => Promise<unknown>][] = [
  ['search.find', READERS, (core, actor, { wiki }) => core.search.find(actor, wiki, { text: 'tides', ip: '10.1.1.1' })],
  ['people.find', READERS, (core, actor, { wiki, vandal }) => core.people.find(actor, wiki, vandal.username)],
  ['reports.send', REPORTERS, (core, actor, { wiki, page }) => core.reports.send(actor, wiki, { about: { page }, text: 'x', ip: '10.1.1.1' })],
  ['moderation.counts', READERS, (core, actor, { wiki }) => core.moderation.counts(actor, wiki)],
  ['menu.read', ADMINS, (core, actor, { wiki }) => core.menu.read(actor, wiki)],
  ['themes.list', ADMINS, (core, actor, { wiki }) => core.themes.list(actor, wiki)],
  ['themes.edit', ADMINS, (core, actor, { wiki, theme }) => core.themes.edit(actor, wiki, theme)],
  ['themes.images', ADMINS, (core, actor, { wiki }) => core.themes.images(actor, wiki, { values: { logo: 'a.png' }, css: '' })],
  ['themes.review', ADMINS, (core, actor, { wiki, theme }) => core.themes.review(actor, wiki, theme)],
  ['themes.versionCss', ADMINS, (core, actor, { wiki, theme }) => core.themes.versionCss(actor, wiki, theme, 1)],
  ['themes.draftCss', ADMINS, (core, actor, { wiki, theme }) => core.themes.draftCss(actor, wiki, theme)],
  ['themes.versions', ADMINS, (core, actor, { wiki, theme }) => core.themes.versions(actor, wiki, theme)],
  ['themes.saveDraft', ADMINS, (core, actor, { wiki, theme, version }) => core.themes.saveDraft(actor, wiki, theme, { values: { bodySize: 20 }, css: '', base: version, saved: 0 })],
  ['themes.discardDraft', ADMINS, (core, actor, { wiki, theme }) => core.themes.discardDraft(actor, wiki, theme)],
  ['themes.publish', ADMINS, (core, actor, { wiki, theme, version }) => core.themes.publish(actor, wiki, theme, { values: { bodySize: 20 }, css: '', base: version, note: '' })],
  ['themes.describeFile', ADMINS, (core, actor, { wiki, theme }) => core.themes.describeFile(actor, wiki, theme)],
  ['themes.writeFile', ADMINS, async (core, actor, { wiki, theme }) => { (await core.themes.writeFile(actor, wiki, theme)).data.destroy() }],
  ['themes.mayOpenFile', ADMINS, (core, actor, { wiki }) => core.themes.mayOpenFile(actor, wiki)],
  ['themes.openFile', ADMINS, (core, actor, { wiki }) => core.themes.openFile(actor, wiki, THEME_FILE, '')],
  ['themes.bringBack', ADMINS, (core, actor, { wiki, theme }) => core.themes.bringBack(actor, wiki, theme, 1)],
  ['elements.list', ADMINS, (core, actor, { wiki }) => core.elements.list(actor, wiki)],
  ['elements.edit', ADMINS, (core, actor, { wiki }) => core.elements.edit(actor, wiki, 'card')],
  ['elements.review', ADMINS, (core, actor, { wiki }) => core.elements.review(actor, wiki, 'card')],
  ['elements.tryOut', ADMINS, (core, actor, { wiki }) => core.elements.tryOut(actor, wiki, 'card', { ...ELEMENT, code: 'y' })],
  ['elements.versions', ADMINS, (core, actor, { wiki }) => core.elements.versions(actor, wiki, 'card')],
  ['elements.version', ADMINS, (core, actor, { wiki }) => core.elements.version(actor, wiki, 'card', 1)],
  ['elements.saveDraft', ADMINS, (core, actor, { wiki, elementVersion }) => core.elements.saveDraft(actor, wiki, 'card', { ...ELEMENT, base: elementVersion, saved: 0 })],
  ['elements.discardDraft', ADMINS, (core, actor, { wiki }) => core.elements.discardDraft(actor, wiki, 'card')],
  ['elements.publish', ADMINS, (core, actor, { wiki, elementVersion }) => core.elements.publish(actor, wiki, 'card', { ...ELEMENT, base: elementVersion, note: '' })],
  ['elements.bringBack', ADMINS, (core, actor, { wiki }) => core.elements.bringBack(actor, wiki, 'card', 1)],
  ['elements.add', ADMINS, (core, actor, { wiki }) => core.elements.add(actor, wiki, { from: 'empty', label: 'Another' })],
  ['elements.rename', ADMINS, (core, actor, { wiki }) => core.elements.rename(actor, wiki, 'card', 'person')],
  ['elements.remove', ADMINS, (core, actor, { wiki }) => core.elements.remove(actor, wiki, 'card')],
  ['elements.restore', ADMINS, (core, actor, { wiki }) => core.elements.restore(actor, wiki, 'card')],
  ['log.list', MODERATORS, (core, actor, { wiki }) => core.log.list(actor, wiki, {})],
  ['reports.list', MODERATORS, (core, actor, { wiki }) => core.reports.list(actor, wiki, {})],
  ['reports.settle', MODERATORS, (core, actor, { wiki, reports }) => core.reports.settle(actor, wiki, reports, '')],
  ['blocks.list', MODERATORS, (core, actor, { wiki }) => core.blocks.list(actor, wiki)],
  ['waiting.list', PEOPLE, (core, actor, { wiki }) => core.waiting.list(actor, wiki, {})],
  ['waiting.read', WATCHERS, (core, actor, { changes }) => core.waiting.read(actor, changes[0]!.id)],
  ['waiting.approve', DECIDERS, (core, actor, { changes }) => core.waiting.approve(actor, changes[0]!.id, { version: changes[0]!.version })],
  ['waiting.decline', DECIDERS, (core, actor, { changes }) => core.waiting.decline(actor, changes[1]!.id, { version: changes[1]!.version, reason: '' })],
  ['waiting.withdraw', AUTHORS, (core, actor, { changes }) => core.waiting.withdraw(actor, changes[2]!.id)],
  ['waiting.declineAll', MODERATORS, (core, actor, { wiki, other }) => core.waiting.declineAll(actor, wiki, other.accountId, '')],
  ['reverts.list', MODERATORS, (core, actor, { wiki, vandal }) => core.reverts.list(actor, wiki, vandal.accountId)],
  ['reverts.read', MODERATORS, (core, actor, { revert }) => core.reverts.read(actor, revert)],
  ['reverts.undo', MODERATORS, (core, actor, { revert }) => core.reverts.undo(actor, revert, { unblock: false })],
  ['reverts.preview', MODERATORS, (core, actor, { wiki, vandal }) => core.reverts.preview(actor, wiki, vandal.accountId, range)],
  ['reverts.revert', MODERATORS, (core, actor, { wiki, vandal }) => core.reverts.revert(actor, wiki, vandal.accountId, range)],
  ['blocks.block', MODERATORS, (core, actor, { wiki, vandal }) => core.blocks.block(actor, wiki, vandal.accountId, { reason: 'x', until: null })],
  ['blocks.unblock', MODERATORS, (core, actor, { wiki, vandal }) => core.blocks.unblock(actor, wiki, vandal.accountId)],
  ['operator.reports', OPERATORS, (core, actor) => core.operator.reports(actor, {})],
  ['operator.settleReports', OPERATORS, (core, actor, { siteReport }) => core.operator.settleReports(actor, [siteReport], '')],
  ['operator.findWiki', OPERATORS, (core, actor) => core.operator.findWiki(actor, 'skerry')],
  ['operator.findAccount', OPERATORS, (core, actor) => core.operator.findAccount(actor, 'ana')],
  ['operator.suspendWiki', OPERATORS, (core, actor, { otherWiki }) => core.operator.suspendWiki(actor, otherWiki, 'x')],
  ['operator.resumeWiki', OPERATORS, (core, actor, { otherWiki }) => core.operator.resumeWiki(actor, otherWiki)],
  ['operator.switchCssOff', OPERATORS, (core, actor, { wiki }) => core.operator.switchCssOff(actor, wiki, 'x')],
  ['operator.switchCssOn', OPERATORS, (core, actor, { wiki }) => core.operator.switchCssOn(actor, wiki)],
  ['operator.suspendAccount', OPERATORS, (core, actor, { vandal }) => core.operator.suspendAccount(actor, vandal.accountId, 'x')],
  ['operator.resumeAccount', OPERATORS, (core, actor, { vandal }) => core.operator.resumeAccount(actor, vandal.accountId)],
  // These close the wiki, so they come last.
  ['wikis.delete', [out, no, no, no, no, no, 'ok', no, blocked, account, wiki], (core, actor, { wiki }) => core.wikis.delete(actor, wiki, { address: 'skerry', password: PASSWORD })],
  ['wikis.keep', [out, no, no, no, no, no, 'ok', no, no, account, no], (core, actor, { wiki }) => core.wikis.keep(actor, wiki)],
  ['operator.deleteWiki', OPERATORS, (core, actor, { wiki }) => core.operator.deleteWiki(actor, wiki, { reason: 'x', now: false })],
  ['operator.log', OPERATORS, (core, actor) => core.operator.log(actor, {})],
]

const folder = await mkdtemp(join(tmpdir(), 'wikistead-everyone-'))
const THEME_FILE = join(folder, 'theme.zip')
beforeAll(async () => {
  const zip = new ZipFile()
  zip.addBuffer(Buffer.from('{"format":1,"name":"x","values":{},"css":""}'), 'theme.json')
  zip.end()
  await pipeline(zip.outputStream, createWriteStream(THEME_FILE))
})
afterAll(() => rm(folder, { recursive: true }))

/** A wiki where something waits, was reported and was reverted, and someone who looks at it. */
async function prepare(who: Who) {
  const world = await createWorld()
  const { core, db } = world
  const ana = await world.person('ana')
  const { wikiId: wiki, page } = await build(world, ana)
  const otherWiki = (await core.wikis.create(ana, { name: 'Other', address: 'other', preset: 'open' })).id
  const vandal = await appoint(world, wiki, await world.person('vandal'), 'member')
  const other = await appoint(world, wiki, await world.person('other'), 'member')
  const spam = (await core.pages.create(vandal, wiki, at('spam'), content('x'))).id
  world.pass({ seconds: 1 })
  const { id: revert } = await core.reverts.revert(ana, wiki, vandal.accountId, range)
  await db.execute(`update wikis set approvals = 9 where address = 'skerry'`)
  for (const name of ['a', 'b', 'c', 'd']) await core.pages.create(other, wiki, at(name), content('x'))
  const { changes } = await core.waiting.list(ana, wiki, {})
  await core.reports.send(other, wiki, { about: { page }, text: 'x', ip: '10.1.1.1' })
  await core.reports.send(other, wiki, { about: 'wiki', text: 'x', ip: '10.1.1.1' })
  const chief = await world.person('chief')
  await core.operator.appoint('chief', true)
  const operator = { ...chief, operator: true }
  const reports = (await core.reports.list(ana, wiki, {})).groups.flatMap(({ reports }) => reports.map(({ id }) => id))
  const siteReport = (await core.operator.reports(operator, {})).groups[0]!.reports[0]!.id
  const { id: theme, versionId: version } = (await core.themes.list(ana, wiki)).themes[0]!
  await core.elements.add(ana, wiki, { from: 'empty', label: 'Card' })
  const elementVersion = (await core.elements.edit(ana, wiki, 'card')).element.versionId
  let actor: Actor | null = null
  if (who === 'operator') actor = operator
  else if (who === 'owner') actor = ana
  else if (who !== 'visitor') {
    actor = await world.person('someone')
    if (who !== 'user') await appoint(world, wiki, actor, who === 'blocked' || who === 'suspended' || who === 'closed' ? 'admin' : who)
  }
  if (who === 'blocked') await core.blocks.block(ana, wiki, actor!.accountId, { reason: 'x', until: null })
  if (who === 'suspended') await core.operator.suspendAccount(operator, actor!.accountId, 'x')
  if (who === 'closed') await core.operator.suspendWiki(operator, wiki, 'x')
  return { core, actor, close: () => world.close(), ids: { wiki, page, spam, vandal, other, changes, reports, revert, siteReport, otherWiki, theme, version, elementVersion } }
}

test.each(WHO.map((who, index) => [who, index] as const))('what this can do: %s', async (who, index) => {
  const { core, actor, ids, close } = await prepare(who)
  for (const [name, expected, run] of CALLS) {
    expect(await run(core, actor, ids).then(() => 'ok', (error) => error.code ?? String(error)), name).toBe(expected[index])
  }
  await close()
})

test('nobody withdraws a change on a suspended wiki', async () => {
  const { core, ids, close } = await prepare('closed')
  await expect(core.waiting.withdraw(ids.other, ids.changes[0]!.id)).rejects.toMatchObject({ code: 'wiki-suspended' })
  await close()
})
