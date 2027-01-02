import sharp from 'sharp'
import type { Actor, Core } from '../src/index.ts'
import { PRESETS } from '../src/index.ts'
import { at, content, type World } from './setup.ts'

/** Things on a wiki that the calls below work on. */
export interface Place {
  wikiId: string
  /** A page, a deleted page and an image. */
  page: string
  gone: string
  file: string
  /** A plain member. */
  member: Actor
}

type Call = [name: string, run: (core: Core, actor: Actor | null, place: Place) => Promise<unknown>]

const picture = sharp({ create: { width: 8, height: 8, channels: 3, background: 'teal' } }).png().toBuffer()
const settings = { name: 'Skerry', description: '', lettering: 'sturdy', license: 'cc-by-sa-4.0', joinPolicy: 'request', approvals: 0, permissions: PRESETS.members.permissions, version: 1 }

const element = { label: 'Card', about: '', fields: [], code: 'x', css: '' }

/** Every function that changes something on a wiki. */
export const CHANGES: Call[] = [
  ['pages.create', (core, actor, { wikiId }) => core.pages.create(actor, wikiId, at('new'), content('x'))],
  ['pages.save', (core, actor, { page }) => core.pages.save(actor, page, { ...content('y'), base: 1 })],
  ['pages.rename', (core, actor, { page }) => core.pages.rename(actor, page, { to: at('other'), keepRedirect: true, summary: '' })],
  ['pages.removeOldAddress', (core, actor, { page }) => core.pages.removeOldAddress(actor, page, at('old'))],
  ['pages.delete', (core, actor, { page }) => core.pages.delete(actor, page, '')],
  ['pages.setAccess', (core, actor, { page }) => core.pages.setAccess(actor, page, {}, { edit: 'admin' })],
  ['pages.setCategoryAccess', (core, actor, { wikiId }) => core.pages.setCategoryAccess(actor, wikiId, 'staff', {}, { edit: 'admin' })],
  ['menu.save', (core, actor, { wikiId }) => core.menu.save(actor, wikiId, [], 1)],
  ['elements.add', (core, actor, { wikiId }) => core.elements.add(actor, wikiId, { from: 'card', label: 'Card' })],
  ['elements.saveDraft', (core, actor, { wikiId, page }) => core.elements.saveDraft(actor, wikiId, 'card', { ...element, base: page, saved: 0 })],
  ['elements.discardDraft', (core, actor, { wikiId }) => core.elements.discardDraft(actor, wikiId, 'card')],
  ['elements.publish', (core, actor, { wikiId, page }) => core.elements.publish(actor, wikiId, 'card', { ...element, base: page, note: '' })],
  ['elements.bringBack', (core, actor, { wikiId }) => core.elements.bringBack(actor, wikiId, 'card', 1)],
  ['elements.rename', (core, actor, { wikiId }) => core.elements.rename(actor, wikiId, 'card', 'cards')],
  ['elements.remove', (core, actor, { wikiId }) => core.elements.remove(actor, wikiId, 'card')],
  ['elements.restore', (core, actor, { wikiId }) => core.elements.restore(actor, wikiId, 'card')],
  ['themes.add', (core, actor, { wikiId }) => core.themes.add(actor, wikiId, { from: 'night', name: 'Night' })],
  ['themes.change', (core, actor, { wikiId, page }) => core.themes.change(actor, wikiId, page, { name: 'Dark' })],
  ['themes.remove', (core, actor, { wikiId, page }) => core.themes.remove(actor, wikiId, page)],
  ['themes.saveDraft', (core, actor, { wikiId, page }) => core.themes.saveDraft(actor, wikiId, page, { values: {}, css: '', base: page, saved: 0 })],
  ['themes.discardDraft', (core, actor, { wikiId, page }) => core.themes.discardDraft(actor, wikiId, page)],
  ['themes.publish', (core, actor, { wikiId, page }) => core.themes.publish(actor, wikiId, page, { values: {}, css: '', base: page, note: '' })],
  ['themes.bringBack', (core, actor, { wikiId, page }) => core.themes.bringBack(actor, wikiId, page, 1)],
  ['themes.choose', (core, actor, { wikiId, page }) => core.themes.choose(actor, wikiId, { category: null, theme: page })],
  ['history.restore', (core, actor, { page }) => core.history.restore(actor, page, 1, { summary: '', base: 2 })],
  ['history.hide', (core, actor, { page }) => core.history.hide(actor, page, 1, { content: true, summary: false, reason: 'x' })],
  ['files.upload', async (core, actor, { wikiId }) => core.files.upload(actor, wikiId, { pageId: null, name: 'b.png', description: '', data: await picture, replace: false })],
  ['files.undelete', (core, actor, { file }) => core.files.undelete(actor, file)],
  ['waiting.declineAll', (core, actor, { wikiId, member }) => core.waiting.declineAll(actor, wikiId, member.accountId, '')],
  ['files.restore', (core, actor, { file }) => core.files.restore(actor, file, 1)],
  ['files.delete', (core, actor, { file }) => core.files.delete(actor, file)],
  ['members.setRole', (core, actor, { wikiId, member }) => core.members.setRole(actor, wikiId, member.accountId, 'trusted')],
  ['members.remove', (core, actor, { wikiId, member }) => core.members.remove(actor, wikiId, member.accountId)],
  ['members.invite', (core, actor, { wikiId }) => core.members.invite(actor, wikiId)],
  ['members.requests', (core, actor, { wikiId }) => core.members.requests(actor, wikiId)],
  ['members.answerRequest', (core, actor, { wikiId, member }) => core.members.answerRequest(actor, wikiId, member.accountId, true)],
  ['members.invitations', (core, actor, { wikiId }) => core.members.invitations(actor, wikiId)],
  ['members.cancelInvitation', (core, actor, { wikiId, member }) => core.members.cancelInvitation(actor, wikiId, member.accountId)],
  ['wikis.updateSettings', (core, actor, { wikiId }) => core.wikis.updateSettings(actor, wikiId, settings)],
  ['blocks.block', (core, actor, { wikiId, member }) => core.blocks.block(actor, wikiId, member.accountId, { reason: 'x', until: null })],
  ['reverts.preview', (core, actor, { wikiId, member }) => core.reverts.preview(actor, wikiId, member.accountId, { since: null, until: null })],
  ['reverts.revert', (core, actor, { wikiId, member }) => core.reverts.revert(actor, wikiId, member.accountId, { since: null, until: null })],
  ['reverts.list', (core, actor, { wikiId, member }) => core.reverts.list(actor, wikiId, member.accountId)],
  ['log.list', (core, actor, { wikiId }) => core.log.list(actor, wikiId, {})],
  ['reports.send', (core, actor, { wikiId, page }) => core.reports.send(actor, wikiId, { about: { page }, text: 'x', ip: '10.1.1.1' })],
  ['reports.list', (core, actor, { wikiId }) => core.reports.list(actor, wikiId, {})],
  ['reports.settle', (core, actor, { wikiId, page }) => core.reports.settle(actor, wikiId, [page], '')],
  ['blocks.list', (core, actor, { wikiId }) => core.blocks.list(actor, wikiId)],
  ['blocks.unblock', (core, actor, { wikiId, member }) => core.blocks.unblock(actor, wikiId, member.accountId)],
]

/** Every function that shows something of a wiki. */
export const READS: Call[] = [
  ['wikis.open', (core, actor, { wikiId }) => core.wikis.open(actor, wikiId)],
  ['pages.find', (core, actor, { wikiId }) => core.pages.find(actor, wikiId, at('tides'))],
  ['pages.markup', (core, actor, { page }) => core.pages.markup(actor, page)],
  ['pages.list', (core, actor, { wikiId }) => core.pages.list(actor, wikiId, {})],
  ['pages.categories', (core, actor, { wikiId }) => core.pages.categories(actor, wikiId)],
  ['pages.tags', (core, actor, { wikiId }) => core.pages.tags(actor, wikiId)],
  ['search.find', (core, actor, { wikiId }) => core.search.find(actor, wikiId, { text: 'tides', ip: '10.1.1.1' })],
  ['pages.deleted', (core, actor, { wikiId }) => core.pages.deleted(actor, wikiId)],
  ['history.list', (core, actor, { page }) => core.history.list(actor, page)],
  ['history.read', (core, actor, { page }) => core.history.read(actor, page, 1)],
  ['history.compare', (core, actor, { page }) => core.history.compare(actor, page, 1, 2)],
  ['history.changes', (core, actor, { wikiId }) => core.history.changes(actor, wikiId, {})],
  ['files.list', (core, actor, { wikiId }) => core.files.list(actor, wikiId, {})],
  ['files.find', (core, actor, { wikiId }) => core.files.find(actor, wikiId, 'a.png')],
  ['files.versions', (core, actor, { file }) => core.files.versions(actor, file)],
  ['files.resolve', (core, actor, { wikiId }) => core.files.resolve(actor, wikiId, ['a.png'])],
  ['people.find', (core, actor, { wikiId, member }) => core.people.find(actor, wikiId, member.username)],
  ['moderation.counts', (core, actor, { wikiId }) => core.moderation.counts(actor, wikiId)],
  ['members.list', (core, actor, { wikiId }) => core.members.list(actor, wikiId, {})],
]

/** A wiki with one of everything, whose owner is `owner`. */
export async function build(world: World, owner: Actor, address = 'skerry', preset: keyof typeof PRESETS = 'members'): Promise<Place> {
  const { core } = world
  const { id: wikiId } = await core.wikis.create(owner, { name: 'Skerry', address, preset })
  const page = (await core.pages.create(owner, wikiId, at('tides'), content('x', { tags: ['sea'] }))).id
  await core.pages.save(owner, page, { ...content('z', { tags: ['sea'] }), base: 1 })
  const gone = (await core.pages.create(owner, wikiId, at('gone'), content('x'))).id
  await core.pages.delete(owner, gone, '')
  const file = (await core.files.upload(owner, wikiId, { pageId: null, name: 'a.png', description: '', data: await picture, replace: false })).id
  const member = await world.person(`member-${address}`)
  await core.members.acceptInvitation(member, new URL((await core.members.invite(owner, wikiId)).url).searchParams.get('token')!)
  return { wikiId, page, gone, file, member }
}
