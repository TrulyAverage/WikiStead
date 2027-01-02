import { readFile } from 'node:fs/promises'
import { schema } from '@wikistead/db'
import { coreRegistry, openRegistry, type PageDocument } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'
import { eq } from 'drizzle-orm'
import sharp from 'sharp'
import type { Actor } from '../src/index.ts'
import { appoint, at, content, override, PASSWORD, type World } from './setup.ts'

export interface FullWiki {
  wikiId: string
  ana: Actor
  /** Pages by what is special about them. */
  pages: Record<'tour' | 'hidden' | 'staff' | 'moved' | 'gone' | 'back', string>
}

const image = (color: string, type: 'png' | 'jpeg' | 'webp' = 'png', width = 30) =>
  sharp({ create: { width, height: 20, channels: 3, background: color } }).withExif({ IFD0: { Copyright: 'someone' } })[type]().toBuffer()

/** With a rule that themes cannot have, which an earlier WikiStead could have allowed. */
export const HARBOUR_CSS = '.ws-box { color: "Ä⚓" }\n@import "x";\n'

/** Builds a wiki that has everything an archive can contain. `ana` owns it. */
export async function buildFullWiki(world: World, address = 'skerry'): Promise<FullWiki> {
  const { core } = world
  const next = () => world.pass({ seconds: 2 })
  const ana = await world.person('ana')
  const wikiId = (await core.wikis.create(ana, { name: 'Skerry ⚓', address, preset: 'members', license: 'cc-by-4.0' })).id
  const mod = await appoint(world, wikiId, await world.person('mod'), 'moderator')
  const zed = await appoint(world, wikiId, await world.person('zed'), 'member')
  const gina = await appoint(world, wikiId, await world.person('gina'), 'trusted')
  await appoint(world, wikiId, await world.person('silent'), 'member')
  await appoint(world, wikiId, await world.person('helper'), 'admin')

  const upload = async (actor: Actor, name: string, data: Buffer, more: { pageId?: string; replace?: boolean; description?: string } = {}) => {
    next()
    return (await core.files.upload(actor, wikiId, { pageId: null, description: '', replace: false, ...more, name, data })).id
  }
  const create = async (actor: Actor, path: string, texts: string | string[], more = {}) => {
    next()
    return (await core.pages.create(actor, wikiId, at(path), content(texts, more))).id
  }
  const save = async (actor: Actor, pageId: string, base: number, texts: string | string[], more = {}) => {
    next()
    await core.pages.save(actor, pageId, { ...content(texts, more), base })
  }

  // Every element, and titles in several scripts.
  await upload(ana, 'map.png', await readFile(new URL('../../../examples/map.png', import.meta.url)), { description: 'A map' })
  const markup = parseMarkup(await readFile(new URL('../../../examples/tour.md', import.meta.url), 'utf8'), coreRegistry)
  if (!markup.ok) throw new Error('The example cannot be read.')
  next()
  const tour = (await core.pages.create(ana, wikiId, at('tour'), { title: 'A tour 🏝️', tags: ['first-steps', 'guide'], theme: null, summary: 'Everything', document: markup.document as PageDocument })).id
  await create(zed, 'guide:مرحبا', 'أهلا', { title: 'مرحبا بكم', tags: ['عربي'] })
  await create(zed, '潮の満ち引き', '満潮', { title: '潮の満ち引き' })
  await create(zed, 'con', 'A name Windows does not allow.')

  // Hidden texts and summaries, and a restored version that shares its text with an earlier one.
  const hidden = await create(zed, 'harbour', 'First words')
  await save(zed, hidden, 1, 'SECRET-TEXT', { summary: 'SECRET-SUMMARY', title: 'SECRET-TITLE' })
  await save(ana, hidden, 2, 'Third words')
  next()
  await core.history.restore(ana, hidden, 1, { summary: 'Back', base: 3 })
  await core.history.hide(mod, hidden, 2, { content: true, summary: true, reason: 'An address' })

  // View limits on a page, a category and an image of a page.
  const staff = await create(ana, 'staff:plans', 'For moderators')
  await override(world, wikiId, { category: 'staff', page: staff }, { view: 'moderator' })
  await override(world, wikiId, { category: 'guide' }, { edit: 'trusted' })
  await override(world, wikiId, { page: staff }, { view: 'moderator', edit: 'admin' })
  await upload(ana, 'plan.png', await image('navy'), { pageId: staff })

  const moved = await create(ana, 'old-name', 'Moves around')
  next()
  await core.pages.rename(ana, moved, { to: at('guide:new-name'), keepRedirect: true, summary: 'Better name' })
  next()
  await core.pages.rename(ana, moved, { to: at('guide:newer-name'), keepRedirect: true, summary: '' })
  const gone = await create(ana, 'gone', 'Deleted')
  await upload(ana, 'on-gone.png', await image('olive'), { pageId: gone })
  next()
  await core.pages.delete(ana, gone, 'Not needed')
  await create(ana, 'gone', 'The same address again')
  const back = await create(gina, 'back', 'Comes back')
  next()
  await core.pages.delete(ana, back, '')
  next()
  await core.pages.undelete(ana, back)
  const never = await create(ana, 'never', 'Removed forever')
  await core.pages.setAccess(ana, never, {}, { edit: 'admin' })
  await core.pages.delete(ana, never, '')
  next()
  await core.pages.removeForever(ana, never)

  // Every kind of image event, and an image large enough for a smaller copy.
  const pier = await upload(zed, 'old-pier.png', await image('teal'), { description: 'The pier' })
  await upload(ana, 'old-pier.png', await image('red'), { replace: true, description: 'The pier, repainted' })
  next()
  await core.files.restore(ana, pier, 1)
  next()
  await core.files.delete(ana, pier)
  next()
  await core.files.undelete(ana, pier)
  const wreck = await upload(ana, 'wreck.jpg', await image('black', 'jpeg'))
  next()
  await core.files.delete(ana, wreck)
  await upload(ana, 'wreck.jpg', await image('brown', 'jpeg', 2000))
  await upload(ana, 'flag.webp', await image('yellow', 'webp'))

  // Reverted work, also of someone whose account is then deleted.
  const vandal = await appoint(world, wikiId, await world.person('vandal'), 'member')
  await create(vandal, 'spam', 'Buy this')
  await save(vandal, back, 3, 'Buy that')
  await upload(vandal, 'flag.webp', await image('pink', 'webp'), { replace: false }).catch(() => {})
  await upload(vandal, 'ad.png', await image('pink'))
  next()
  await core.reverts.revert(mod, wikiId, vandal.accountId, { since: null, until: null, block: { reason: 'Spam', until: null } })
  next()
  await core.accounts.remove(gina, PASSWORD)

  // Something that had to wait, and something that still does.
  await world.db.update(schema.wikis).set({ approvals: 3 }).where(eq(schema.wikis.id, wikiId))
  const newcomer = await appoint(world, wikiId, await world.person('newcomer'), 'member')
  await create(newcomer, 'hello', 'I am new')
  const [change] = (await core.waiting.list(mod, wikiId, {})).changes
  next()
  await core.waiting.approve(mod, change!.id, { version: change!.version })
  await create(newcomer, 'waiting', 'WAITING-TEXT')
  await core.reports.send(zed, wikiId, { about: { page: moved }, text: 'REPORT-TEXT', ip: '10.77.1.1' })

  // Four themes, one of them with two versions, and one that was removed after a page had used it.
  next()
  const night = await core.themes.add(ana, wikiId, { from: 'night', name: 'Night 🌙' })
  next()
  const harbour = await core.themes.add(ana, wikiId, { from: 'harbour', name: 'Harbour' })
  next()
  const clear = await core.themes.add(ana, wikiId, { from: 'clear', name: 'Clear' })
  next()
  const removed = await core.themes.add(ana, wikiId, { from: 'arcade', name: 'Arcade' })
  await core.themes.change(ana, wikiId, clear, { adminsOnly: true })
  next()
  const [second] = await world.db.insert(schema.themeVersions).values({ themeId: harbour, number: 2, values: { ink: '#001122', menuPlace: 'left' }, css: HARBOUR_CSS, note: 'Darker', authorId: zed.accountId, createdAt: world.context.now() }).returning()
  await world.db.update(schema.themes).set({ versionId: second!.id }).where(eq(schema.themes.id, harbour))
  await core.themes.choose(ana, wikiId, { category: null, theme: night })
  await core.themes.choose(ana, wikiId, { category: 'guide', theme: harbour })
  await core.themes.choose(ana, wikiId, { category: 'tale', theme: clear })
  const themed = await create(ana, 'tale:crossing', 'In another look', { theme: removed })
  await save(ana, themed, 1, 'In another look', { theme: harbour })
  await core.themes.remove(ana, wikiId, removed)
  await core.menu.save(ana, wikiId, [{ label: 'Home', to: 'home' }, { label: 'More', links: [{ label: 'Tour', to: 'tour' }, { label: 'Weather', to: 'https://weather.example.org/' }] }], 1)

  // Elements of its own: one in another, one with a former name, one with an author who left, and one that was deleted.
  const publish = async (name: string, change: object, note = '') => {
    next()
    const { element } = await core.elements.edit(ana, wikiId, name)
    await core.elements.publish(ana, wikiId, name, { ...element, ...change, base: element.versionId, note })
  }
  const addElement = async (from: string, label: string) => {
    next()
    return core.elements.add(ana, wikiId, { from, label })
  }
  await addElement('notice', 'Notice ⚠️')
  await addElement('card', 'Card')
  await publish('card', { label: 'Character card', code: ':::own-notice{kind="Note"}\n[name]\n:::\n\n:::show{when="side" is="Hero"}\n**Hero**\n:::\n\n[content]\n', css: HARBOUR_CSS.split('\n')[0]! + '\n' }, 'With a notice')
  next()
  await core.elements.rename(ana, wikiId, 'card', 'character')
  next()
  await core.elements.rename(ana, wikiId, 'character', 'character-card')
  await addElement('empty', 'Short-lived')
  await world.db.update(schema.elementVersions).set({ authorId: gina.accountId }).where(eq(schema.elementVersions.label, 'Short-lived'))
  const filled = parseMarkup(':::card{name="Mara ⚓" side="Hero"}\nShe keeps the light.\n:::\n\n:::short-lived\nStill here.\n:::', openRegistry)
  if (!filled.ok) throw new Error('The elements cannot be read.')
  next()
  await core.pages.create(ana, wikiId, at('mara'), { title: 'Mara', tags: [], theme: null, summary: '', document: filled.document })
  next()
  await core.elements.remove(ana, wikiId, 'short-lived')

  // An author who came from another wiki.
  const [imported] = await world.db.insert(schema.accounts).values({
    username: 'imported-1a2b3c4d', email: '', passwordHash: '', deletedAt: new Date(), importedInto: wikiId, importedName: 'Élodie', importedRole: 'admin',
  }).returning()
  await world.db.update(schema.revisions).set({ authorId: imported!.id }).where(eq(schema.revisions.pageId, moved))

  next()
  const { version: settingsVersion, ...settings } = await core.wikis.settings(ana, wikiId)
  await core.wikis.updateSettings(ana, wikiId, { ...settings, description: 'Rocks & birds', version: settingsVersion })
  await core.members.setRole(ana, wikiId, zed.accountId, 'trusted')
  await world.db.insert(schema.moderationLog).values({ wikiId, actorId: ana.accountId, action: 'wiki-suspended', details: { operator: true, reason: 'Checked' }, createdAt: new Date() })
  await world.db.insert(schema.moderationLog).values({ wikiId, actorId: ana.accountId, action: 'wiki-resumed', details: { operator: true }, createdAt: new Date() })
  next()
  return { wikiId, ana, pages: { tour, hidden, staff, moved, gone, back } }
}
