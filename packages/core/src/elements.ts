import { randomUUID } from 'node:crypto'
import { type Queries, schema } from '@wikistead/db'
import { checkElementName, type Field, type OwnElement, ownName, type PageDocument } from '@wikistead/document'
import { ELEMENT_STARTERS, type ElementContent, namesIn, parseTemplate, suggestElementName, type Template } from '@wikistead/elements'
import { fontFaces } from '@wikistead/theme/font-files'
import { and, asc, count, eq, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import type { AnyPgColumn } from 'drizzle-orm/pg-core'
import { type Entry, enter, writeLog } from './access.ts'
import { type Actor, type Context, DAY, HOUR, later } from './context.ts'
import { createElementDrafts, elementDraftsOn } from './element-drafts.ts'
import type { Heavy } from './heavy.ts'
import { checkLine } from './names.ts'
import { cssOffOf, type Suspension } from './operator.ts'
import { invalid, Problem } from './problem.ts'
import { countAttempt } from './rate-limits.ts'

const { elementNames, elements, elementVersions, pages, pageWords, wikis } = schema

export const MOST_ELEMENTS = 200
export const MOST_ELEMENT_LABEL = 60
/** How long a deleted element can still be brought back. */
export const ELEMENT_DELETED_FOR = 30 * DAY
/** How many elements can use each other in a row. */
const MOST_LEVELS = 5

/** An element as pages need it. */
export interface KnownElement extends Template {
  versionId: string
  /** Whether it has CSS that someone wrote, and no operator switched that off. */
  css: boolean
  formerNames: string[]
}

export interface ElementEntry {
  name: string
  label: string
  about: string
  /** How many pages change when it does. */
  pages: number
  /** Who has changes that are not published. */
  drafts: string[]
  /** When it was deleted, and when it will be gone for good. */
  deleted: { at: Date; until: Date } | null
}

/** A page can name more elements than a question to the database can have values, so they go as one. */
const isAny = (column: AnyPgColumn, names: string[]) => sql`${column} = any(${sql.param(names)}::text[])`

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const noElement = () => new Problem('no-element', 'There is no such element here. Someone may have removed it.')

export type ElementRow = typeof elements.$inferSelect

/** Finds an element by its name, or by one that it had before. */
export async function findElement(queries: Queries, wikiId: string, name: string, { deleted = false } = {}): Promise<ElementRow> {
  const open = deleted ? undefined : isNull(elements.deletedAt)
  if (ownName(`own:${name}`) === null) throw noElement()
  const [element] = await queries.select().from(elements).where(and(eq(elements.wikiId, wikiId), eq(elements.name, name), open))
  if (element) return element
  const [former] = await queries.select({ element: elements }).from(elementNames).innerJoin(elements, eq(elements.id, elementNames.elementId)).where(and(eq(elementNames.wikiId, wikiId), eq(elementNames.name, name), open))
  if (!former) throw noElement()
  return former.element
}

/** What is known about the elements with these names, under the name that was asked for. With `deleted`, also about those. */
export async function describeElements(queries: Queries, wikiId: string, names: string[], { deleted = false } = {}): Promise<OwnElement[]> {
  if (names.length === 0) return []
  const open = deleted ? undefined : isNull(elements.deletedAt)
  const COLUMNS = { label: elementVersions.label, about: elementVersions.about, fields: elementVersions.fields, content: elementVersions.content }
  const [now, former] = await Promise.all([
    queries.select({ name: elements.name, ...COLUMNS }).from(elements).innerJoin(elementVersions, eq(elementVersions.id, elements.versionId)).where(and(eq(elements.wikiId, wikiId), isAny(elements.name, names), open)),
    queries.select({ name: elementNames.name, ...COLUMNS }).from(elementNames).innerJoin(elements, eq(elements.id, elementNames.elementId)).innerJoin(elementVersions, eq(elementVersions.id, elements.versionId))
      .where(and(eq(elementNames.wikiId, wikiId), isAny(elementNames.name, names), open)),
  ])
  return [...now, ...former] as OwnElement[]
}

/** The wiki's own elements on some versions of a page, also deleted ones, for saying what changed. */
export const ownOn = (queries: Queries, wikiId: string, ...contents: { document: PageDocument }[]) =>
  describeElements(queries, wikiId, [...new Set(contents.flatMap(({ document }) => namesIn(document)))], { deleted: true })

/** Refuses a page with elements that the wiki does not have. Those that were on the page before can stay. */
export async function settleElements(queries: Queries, wikiId: string, document: PageDocument, before: string[]): Promise<void> {
  const fresh = namesIn(document).filter((name) => !before.includes(name))
  const known = await describeElements(queries, wikiId, fresh)
  const unknown = fresh.find((name) => !known.some((element) => element.name === name))
  if (unknown) throw new Problem('invalid', `This wiki has no element called "${unknown}".`, { field: 'text' })
}

/** Which elements are in which, by name. Names from before count for the element that has them now. */
export async function readGraph(queries: Queries, wikiId: string): Promise<{ uses: Map<string, string[]>; now(name: string): string }> {
  const [found, former] = await Promise.all([
    queries.select({ name: elements.name, uses: elementVersions.uses }).from(elements).innerJoin(elementVersions, eq(elementVersions.id, elements.versionId)).where(eq(elements.wikiId, wikiId)),
    queries.select({ name: elementNames.name, now: elements.name }).from(elementNames).innerJoin(elements, eq(elements.id, elementNames.elementId)).where(eq(elementNames.wikiId, wikiId)),
  ])
  const names = new Map(former.map(({ name, now }) => [name, now]))
  return { uses: new Map(found.map(({ name, uses }) => [name, uses])), now: (name) => names.get(name) ?? name }
}

/** All elements that can be reached from some, themselves included. */
export function reachable(start: string[], { uses, now }: Awaited<ReturnType<typeof readGraph>>): Set<string> {
  const found = new Set<string>()
  const open = start.map(now)
  while (open.length > 0) {
    const name = open.pop()!
    if (found.has(name)) continue
    found.add(name)
    open.push(...(uses.get(name) ?? []).map(now))
  }
  return found
}

/** How many pages show each element, also as a part of another one. */
export async function countPages(queries: Queries, wikiId: string): Promise<(name: string) => number> {
  const [graph, used] = await Promise.all([
    readGraph(queries, wikiId),
    queries.select({ names: pageWords.elements, pages: count() }).from(pageWords).innerJoin(pages, eq(pages.id, pageWords.pageId))
      .where(and(eq(pages.wikiId, wikiId), isNull(pages.deletedAt), sql`${pageWords.elements} <> '{}'`)).groupBy(pageWords.elements),
  ])
  const counts = new Map<string, number>()
  for (const { names, pages } of used) for (const name of reachable(names, graph)) counts.set(name, (counts.get(name) ?? 0) + pages)
  return (name) => counts.get(name) ?? 0
}

const MOST_KEPT = 200
const MOST_KEPT_SIZE = 20_000_000
const MOST_SHEETS = 50

type StoredVersion = Pick<typeof elementVersions.$inferSelect, 'label' | 'about' | 'content'> & { fields: Field[]; document: PageDocument; own: boolean; size: number }

export type ElementChange = <Result>(actor: Actor | null, wikiId: string, run: (tx: Queries, entry: Entry) => Promise<Result>) => Promise<Result>

/** Code and CSS are checked by `publishing` before they are published, and CSS by `reading` for those who look at pages. */
export function createElements(context: Context, publishing: Heavy, reading: Heavy) {
  const { db } = context
  /** What was used last. Versions never change. */
  const kept = new Map<string, StoredVersion>()
  let keptSize = 0
  const finished = new Map<string, string>()

  /** Only one change at a time, so that nobody gets past a limit and no circle arises. */
  const change: ElementChange = (actor, wikiId, run) => db.transaction(async (tx) => run(tx, await enter(tx, actor, wikiId, 'manage', { lock: true })))
  const countChange = (actor: Actor | null) => countAttempt(context, { key: `elements:${actor!.accountId}`, count: 200, period: HOUR })

  /** Refuses a name that another element has or had. */
  async function requireFree(queries: Queries, wikiId: string, name: string, own?: string): Promise<void> {
    const wrong = checkElementName(name)
    if (wrong) throw invalid('name', wrong)
    const [[taken], [former]] = await Promise.all([
      queries.select({ id: elements.id, deletedAt: elements.deletedAt }).from(elements).where(and(eq(elements.wikiId, wikiId), eq(elements.name, name))),
      queries.select({ id: elementNames.elementId }).from(elementNames).where(and(eq(elementNames.wikiId, wikiId), eq(elementNames.name, name))),
    ])
    if (taken && taken.id !== own) throw invalid('name', taken.deletedAt ? `A deleted element is called ${name}. Restore it, or choose another name.` : `There is already an element called ${name}.`)
    if (former && former.id !== own) throw invalid('name', `Another element was called ${name} before, and pages can still use that name.`)
  }

  async function load(queries: Queries, versionIds: string[]): Promise<Map<string, StoredVersion>> {
    const missing = versionIds.filter((id) => !kept.has(id))
    const rows = missing.length === 0 ? [] : await queries.select({
      id: elementVersions.id, label: elementVersions.label, about: elementVersions.about, fields: elementVersions.fields, document: elementVersions.document, content: elementVersions.content,
      own: sql<boolean>`${elementVersions.css} <> ''`, size: sql<number>`octet_length(${elementVersions.document}::text)`.mapWith(Number),
    }).from(elementVersions).where(inArray(elementVersions.id, missing))
    const result = new Map<string, StoredVersion>()
    for (const { id, ...version } of rows) result.set(id, version as StoredVersion)
    for (const id of versionIds) {
      const version = result.get(id) ?? kept.get(id)
      if (!version) continue
      result.set(id, version)
      if (kept.delete(id)) keptSize -= version.size
      kept.set(id, version)
      keptSize += version.size
    }
    while (kept.size > MOST_KEPT || keptSize > MOST_KEPT_SIZE) {
      const [oldest, { size }] = kept.entries().next().value!
      kept.delete(oldest)
      keptSize -= size
    }
    return result
  }

  const HEAD = { id: elements.id, name: elements.name, versionId: elements.versionId, uses: elementVersions.uses, cssOffAt: wikis.cssOffAt }
  const heads = (where: ReturnType<typeof and>) => db.select(HEAD).from(elements).innerJoin(elementVersions, eq(elementVersions.id, elements.versionId)).innerJoin(wikis, eq(wikis.id, elements.wikiId)).where(and(isNull(elements.deletedAt), where))

  async function complete(found: Awaited<ReturnType<typeof heads>>): Promise<KnownElement[]> {
    if (found.length === 0) return []
    const [versions, former] = await Promise.all([
      load(db, found.map(({ versionId }) => versionId)),
      db.select({ id: elementNames.elementId, name: elementNames.name }).from(elementNames).where(inArray(elementNames.elementId, found.map(({ id }) => id))).orderBy(asc(elementNames.name)),
    ])
    return found.flatMap(({ id, name, versionId, cssOffAt }) => {
      const version = versions.get(versionId)
      if (!version) return []
      const { own, size: _, ...rest } = version
      return [{ name, versionId, ...rest, css: own && cssOffAt === null, formerNames: former.filter((row) => row.id === id).map((row) => row.name) }]
    })
  }

  return {
    ...createElementDrafts(context, publishing, change),

    /** All elements, the deleted ones at the end. */
    async list(actor: Actor | null, wikiId: string): Promise<{ elements: ElementEntry[]; cssOff: Suspension | null }> {
      const { wiki } = await enter(db, actor, wikiId, 'manage')
      const [found, pagesOf, drafts] = await Promise.all([
        db.select({ id: elements.id, name: elements.name, deletedAt: elements.deletedAt, label: elementVersions.label, about: elementVersions.about }).from(elements)
          .innerJoin(elementVersions, eq(elementVersions.id, elements.versionId)).where(eq(elements.wikiId, wikiId)),
        countPages(db, wikiId), elementDraftsOn(db, wikiId),
      ])
      return {
        elements: found.sort((a, b) => Number(a.deletedAt !== null) - Number(b.deletedAt !== null) || a.label.localeCompare(b.label, 'en')).map(({ id, deletedAt, ...element }) => ({
          ...element, pages: pagesOf(element.name), drafts: drafts.filter(({ elementId }) => elementId === id).map(({ username }) => username),
          deleted: deletedAt && { at: deletedAt, until: new Date(deletedAt.getTime() + ELEMENT_DELETED_FOR) },
        })),
        cssOff: cssOffOf(wiki),
      }
    },

    /** Adds a copy of an example. Without a name for code, it gets one from its label. Returns that name. */
    async add(actor: Actor | null, wikiId: string, input: { from: string; label: string; name?: string }): Promise<string> {
      await enter(db, actor, wikiId, 'manage')
      if (!Object.hasOwn(ELEMENT_STARTERS, input.from)) throw invalid('from', 'Choose an element to start from.')
      const label = checkLine('label', input.label, { min: 1, max: MOST_ELEMENT_LABEL })
      await countChange(actor)
      const { about, fields, code, css } = ELEMENT_STARTERS[input.from as keyof typeof ELEMENT_STARTERS]
      const template = parseTemplate(code, fields, { elements: [], kept: [] })
      if (!template.ok) throw new Error(`The example ${input.from} has a mistake.`)
      return change(actor, wikiId, async (tx) => {
        const [names, former] = await Promise.all([
          tx.select({ name: elements.name }).from(elements).where(eq(elements.wikiId, wikiId)), tx.select({ name: elementNames.name }).from(elementNames).where(eq(elementNames.wikiId, wikiId)),
        ])
        if (names.length >= MOST_ELEMENTS) throw new Problem('element-limit', `A wiki can have ${MOST_ELEMENTS} elements, counting those that were deleted in the last 30 days.`)
        const taken = new Set([...names, ...former].map(({ name }) => name))
        const name = input.name?.trim() || suggestElementName(label, (name) => taken.has(name) || checkElementName(name) !== null)
        await requireFree(tx, wikiId, name)
        const [versionId, at] = [randomUUID(), context.now()]
        const [element] = await tx.insert(elements).values({ wikiId, name, versionId, createdAt: at }).returning({ id: elements.id })
        await tx.insert(elementVersions).values({
          id: versionId, elementId: element!.id, number: 1, label, about, fields, document: template.document, content: template.content, uses: namesIn(template.document), css, authorId: actor!.accountId, createdAt: at,
        })
        await writeLog(tx, { wikiId, actor, action: 'element-added', details: { element: label, name }, at })
        return name
      })
    },

    /** Gives an element another name in code. Pages can go on with the one before. */
    async rename(actor: Actor | null, wikiId: string, name: string, to: string): Promise<void> {
      await enter(db, actor, wikiId, 'manage')
      await countChange(actor)
      await change(actor, wikiId, async (tx) => {
        const element = await findElement(tx, wikiId, name)
        if (element.name === to) return
        await requireFree(tx, wikiId, to, element.id)
        await tx.delete(elementNames).where(and(eq(elementNames.wikiId, wikiId), eq(elementNames.name, to)))
        await tx.insert(elementNames).values({ wikiId, name: element.name, elementId: element.id })
        await tx.update(elements).set({ name: to }).where(eq(elements.id, element.id))
        await writeLog(tx, { wikiId, actor, action: 'element-renamed', details: { from: element.name, to }, at: context.now() })
      })
    },

    /** Deletes an element. Pages keep what people filled in. */
    async remove(actor: Actor | null, wikiId: string, name: string): Promise<void> {
      await change(actor, wikiId, async (tx) => {
        const element = await findElement(tx, wikiId, name)
        await tx.update(elements).set({ deletedAt: context.now() }).where(eq(elements.id, element.id))
        await writeLog(tx, { wikiId, actor, action: 'element-removed', details: { name: element.name }, at: context.now() })
      })
    },

    /** Brings back a deleted element. */
    async restore(actor: Actor | null, wikiId: string, name: string): Promise<void> {
      await change(actor, wikiId, async (tx) => {
        const element = await findElement(tx, wikiId, name, { deleted: true })
        if (element.deletedAt === null) return
        await tx.update(elements).set({ deletedAt: null }).where(eq(elements.id, element.id))
        await writeLog(tx, { wikiId, actor, action: 'element-restored', details: { name: element.name }, at: context.now() })
      })
    },

    /** The elements with these names, and all that they need. It is for pages that someone may see already. */
    async named(wikiId: string, names: string[]): Promise<(name: string) => KnownElement | null> {
      const byName = new Map<string, KnownElement>()
      let wanted = names
      for (let level = 0; level < MOST_LEVELS && wanted.length > 0; level++) {
        const former = db.select({ id: elementNames.elementId }).from(elementNames).where(and(eq(elementNames.wikiId, wikiId), isAny(elementNames.name, wanted)))
        const found = await heads(and(eq(elements.wikiId, wikiId), sql`(${isAny(elements.name, wanted)} or ${inArray(elements.id, former)})`))
        for (const element of await complete(found)) for (const name of [element.name, ...element.formerNames]) byName.set(name, element)
        wanted = [...new Set(found.flatMap(({ uses }) => uses))].filter((name) => !byName.has(name))
      }
      return (name) => byName.get(name) ?? null
    },

    /** Every element that pages can use now, by label. It is for people who may edit already. */
    async all(wikiId: string): Promise<KnownElement[]> {
      return (await complete(await heads(eq(elements.wikiId, wikiId)))).sort((a, b) => a.label.localeCompare(b.label, 'en'))
    },

    /**
     * The style sheet of one version of an element. `name` is the one that the page gives its box. `off` says that it is
     * missing because an operator switched CSS off. Null if the wiki has no such version.
     */
    async css(wikiId: string, versionId: string, name: string): Promise<{ css: string; off: boolean } | null> {
      if (!UUID.test(versionId) || ownName(`own:${name}`) === null) return null
      const [version] = await db.select({ css: elementVersions.css, offAt: wikis.cssOffAt }).from(elementVersions).innerJoin(elements, eq(elements.id, elementVersions.elementId)).innerJoin(wikis, eq(wikis.id, elements.wikiId))
        .where(and(eq(elementVersions.id, versionId), eq(elements.wikiId, wikiId)))
      if (!version) return null
      if (version.offAt !== null) return { css: '', off: true }
      const key = `${versionId} ${name}`
      let sheet = finished.get(key)
      if (sheet === undefined) {
        const { css, fonts } = version.css === '' ? { css: '', fonts: [] } : await reading.css(version.css, { within: `ws-in-${name}` })
        sheet = fonts.map(fontFaces).join('') + css
      }
      finished.delete(key)
      finished.set(key, sheet)
      if (finished.size > MOST_SHEETS) finished.delete(finished.keys().next().value!)
      return { css: sheet, off: false }
    },
  }
}

/** Removes elements whose time is over. */
export async function forgetElements(context: Pick<Context, 'db' | 'now'>): Promise<void> {
  await context.db.delete(elements).where(and(isNotNull(elements.deletedAt), lte(elements.deletedAt, later(context, -ELEMENT_DELETED_FOR))))
}

export type { ElementContent }
