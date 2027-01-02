import { randomUUID } from 'node:crypto'
import { type Queries, schema } from '@wikistead/db'
import { type Field, isFieldName, type OwnElement, type PageDocument } from '@wikistead/document'
import { changedElementParts, checkFields, type ElementContent, type ElementPart, looseFields, mergeElementContent, namesIn, serializeTemplate, type Template } from '@wikistead/elements'
import { isTooLong, tidyCss } from '@wikistead/theme'
import { fontFaces } from '@wikistead/theme/font-files'
import { and, asc, desc, eq, inArray, isNull, lt, sql } from 'drizzle-orm'
import { enter, writeLog } from './access.ts'
import type { LineChange } from './compare.ts'
import { type Actor, type Context, HOUR } from './context.ts'
import { countPages, type ElementChange, type ElementRow, findElement, MOST_ELEMENT_LABEL, reachable, readGraph } from './elements.ts'
import type { Heavy } from './heavy.ts'
import { checkLine } from './names.ts'
import { cssOffOf, type Suspension } from './operator.ts'
import { invalid, Problem } from './problem.ts'
import { countAttempt } from './rate-limits.ts'
import { type Author, authorColumns, authorOf } from './revise.ts'
import { firstSave, type ImageState, imageStates, MOST_NOTE } from './theme-drafts.ts'

const { accounts, elementDrafts, elementNames, elements, elementVersions, members, pageContents, pages, pageWords } = schema

export const MOST_ELEMENT_CODE = 100_000
export const MOST_ELEMENT_CSS = 20_000
export const MOST_ABOUT = 200
const PAGE_SIZE = 50
const MOST_SAVES = 1500
const MOST_TRIES = 6000
const MOST_IMAGES = 200

/** A mistake, with the place that it is in. */
export interface ElementProblem {
  part: ElementPart
  message: string
  line?: number
  column?: number
  /** The place of a field in the list, and which of its parts is wrong. */
  field?: number
  of?: string
}

export interface ElementDraft extends ElementContent {
  /** The version it started from. */
  base: string
  /** Changes each time the draft is saved. Without a draft it is 0. */
  saved: number
}

/** A version someone else published, joined with what the person changed. */
export interface NewerElement {
  by: string | null
  versionId: string
  /** Both people's changes. Where they contradict each other, those of the person. */
  content: ElementContent
  conflicts: ElementPart[]
  theirs: ElementContent
}

export interface ElementEdit {
  element: { name: string; versionId: string; number: number } & ElementContent
  draft: ElementDraft | null
  newer: NewerElement | null
  cssOff: Suspension | null
  others: { username: string; at: Date }[]
  /** How many pages show it. */
  pages: number
  /** What keeps the draft from being published, or the element without one. */
  problems: ElementProblem[]
  hints: ElementProblem[]
  /** The images that its CSS names. */
  images: Record<string, ImageState>
  /** Null as long as it has a mistake. */
  shown: ShownElement | null
}

/** An element as a page would show it, with the style sheet for its box. */
export interface ShownElement {
  template: Template
  css: string
}

/** What publishing would change. */
export interface ElementReview extends ElementEdit {
  changed: ElementPart[]
  code: LineChange[] | null
  css: LineChange[] | null
  /** Both have names of their own, so that they can stand on one screen. */
  before: ShownElement
  after: ShownElement | null
  /** Fields that pages can no longer fill in, and how many do so now. What they say stays on the pages. */
  removedFields: { name: string; label: string; pages: number }[]
}

export interface ElementVersionEntry {
  number: number
  note: string
  at: Date
  author: Author | null
}

const noVersion = () => new Problem('no-version', 'There is no such version of this element.')

const MANAGERS = ['admin', 'owner'] as const

export const elementDraftsOn = (queries: Queries, wikiId: string) => queries.select({ elementId: elementDrafts.elementId, accountId: elementDrafts.accountId, username: accounts.username, at: elementDrafts.updatedAt }).from(elementDrafts)
  .innerJoin(elements, eq(elements.id, elementDrafts.elementId)).innerJoin(accounts, eq(accounts.id, elementDrafts.accountId))
  .innerJoin(members, and(eq(members.wikiId, elements.wikiId), eq(members.accountId, elementDrafts.accountId), inArray(members.role, [...MANAGERS])))
  .where(eq(elements.wikiId, wikiId)).orderBy(asc(accounts.username))

/** Brings what someone is working on into its form. It can have mistakes, but not any size. */
export function looseContent(input: ElementContent): ElementContent {
  const line = (value: unknown, most: number) => String(value ?? '').replace(/[\0\r\n]+/g, ' ').slice(0, most).toWellFormed()
  const code = String(input.code ?? '').replace(/\r\n?/g, '\n').replaceAll('\0', '').toWellFormed()
  if (code.length > MOST_ELEMENT_CODE) throw invalid('code', `This is too long. The code of an element can have ${MOST_ELEMENT_CODE / 1000} KB.`)
  const css = tidyCss(String(input.css ?? ''))
  if (isTooLong(css, MOST_ELEMENT_CSS)) throw invalid('css', `This is too long. The CSS of an element can have ${MOST_ELEMENT_CSS / 1000} KB.`)
  return { label: line(input.label, MOST_ELEMENT_LABEL), about: line(input.about, MOST_ABOUT), fields: looseFields(input.fields), code, css }
}

type VersionRow = typeof elementVersions.$inferSelect

const contentOfVersion = ({ label, about, fields, document, css }: Pick<VersionRow, 'label' | 'about' | 'fields' | 'document' | 'css'>): ElementContent =>
  ({ label, about, fields: fields as Field[], code: serializeTemplate(document as PageDocument), css })

/** The elements that another one can use, as the parser needs them. Former names stay possible where they are used. */
async function usable(queries: Queries, wikiId: string, kept: string[]): Promise<{ elements: OwnElement[]; kept: string[] }> {
  const [found, former] = await Promise.all([
    queries.select({ name: elements.name, label: elementVersions.label, about: elementVersions.about, fields: elementVersions.fields, content: elementVersions.content }).from(elements)
      .innerJoin(elementVersions, eq(elementVersions.id, elements.versionId)).where(and(eq(elements.wikiId, wikiId), isNull(elements.deletedAt))),
    queries.select({ name: elementNames.name }).from(elementNames).innerJoin(elements, eq(elements.id, elementNames.elementId)).where(and(eq(elementNames.wikiId, wikiId), isNull(elements.deletedAt))),
  ])
  return { elements: found as OwnElement[], kept: [...kept, ...former.map(({ name }) => name)] }
}

/** Changing an element: everyone works on a draft of their own, and publishing makes it a version that pages show. */
export function createElementDrafts(context: Context, heavy: Heavy, change: ElementChange) {
  const { db } = context
  const countChange = (actor: Actor | null) => countAttempt(context, { key: `elements:${actor!.accountId}`, count: 200, period: HOUR })

  async function findVersion(queries: Queries, elementId: string, where: { id: string } | { number: number }): Promise<VersionRow> {
    const wanted = 'id' in where ? (/^[0-9a-f-]{36}$/.test(where.id) ? eq(elementVersions.id, where.id) : null)
      : Number.isInteger(where.number) && where.number > 0 && where.number < 2 ** 31 ? eq(elementVersions.number, where.number) : null
    const [version] = wanted ? await queries.select().from(elementVersions).where(and(eq(elementVersions.elementId, elementId), wanted)) : []
    if (!version) throw noVersion()
    return version
  }

  async function joined(queries: Queries, baseId: string, current: VersionRow, mine: ElementContent): Promise<NewerElement> {
    const base = await findVersion(queries, current.elementId, { id: baseId })
    const [author] = current.authorId ? await queries.select(authorColumns).from(accounts).where(eq(accounts.id, current.authorId)) : []
    const theirs = contentOfVersion(current)
    const { content, conflicts } = mergeElementContent(contentOfVersion(base), mine, theirs)
    return { by: author ? authorOf(author).name : null, versionId: current.id, content, conflicts, theirs }
  }

  /** Looks for everything that keeps an element from being published. Without problems, `finished` is what to store. */
  async function examine(wikiId: string, element: ElementRow, kept: string[], content: ElementContent) {
    const problems: ElementProblem[] = []
    const line = (part: 'label' | 'about', limits: { min: number; max: number }) => {
      try {
        return checkLine(part, content[part], limits)
      } catch (error) {
        if (!(error instanceof Problem)) throw error
        problems.push({ part, message: error.message })
        return ''
      }
    }
    const [label, about] = [line('label', { min: 1, max: MOST_ELEMENT_LABEL }), line('about', { min: 0, max: MOST_ABOUT })]
    const fields = checkFields(content.fields)
    if (!fields.ok) problems.push(...fields.problems.map(({ field, part, message }) => ({ part: 'fields' as const, field, of: part, message })))
    const [template, css] = await Promise.all([
      // Fields with other mistakes still count here, so that the code does not seem wrong as well.
      usable(db, wikiId, kept).then((own) => heavy.template(content.code, fields.ok ? fields.fields : content.fields.filter(({ name }) => isFieldName(name)), own)),
      content.css === '' ? { problems: [], images: [] } : heavy.css(content.css, { within: `ws-in-${element.name}` }),
    ])
    if (!template.ok) problems.push(...template.problems.slice(0, 50).map((problem) => ({ part: 'code' as const, ...problem })))
    else if (await closesCircle(db, element, namesIn(template.document))) problems.push({ part: 'code', message: CIRCLE })
    problems.push(...css.problems.map((problem) => ({ part: 'css' as const, ...problem })))
    return {
      problems, hints: template.ok ? template.hints.map((hint) => ({ part: 'code' as const, ...hint })) : [], images: css.images,
      finished: problems.length === 0 && fields.ok && template.ok ? { label, about, fields: fields.fields, document: template.document, content: template.content, uses: namesIn(template.document), css: content.css } : null,
    }
  }

  /** The style sheet of an element, for a screen that shows it before it is published. */
  async function sheetOf(name: string, source: string): Promise<string> {
    if (source === '') return ''
    const { css, fonts } = await heavy.css(source, { within: `ws-in-${name}` })
    return fonts.map(fontFaces).join('') + css
  }

  /** On how many pages something is filled in for fields of an element. */
  async function countFilled(element: ElementRow, fields: string[]): Promise<number[]> {
    if (fields.length === 0) return []
    const former = await db.select({ name: elementNames.name }).from(elementNames).where(eq(elementNames.elementId, element.id))
    const names = [element.name, ...former.map(({ name }) => name)]
    const isOne = names.map((name) => `@.type == "own:${name}"`).join(' || ')
    const columns = Object.fromEntries(fields.map((field, index) => [`f${index}`, sql<number>`count(*) filter (where jsonb_path_exists(${pageContents.document}, ${`$.** ? (${isOne}).settings."${field}"`}::jsonpath))`.mapWith(Number)]))
    const [row] = await db.select(columns).from(pageWords).innerJoin(pages, eq(pages.id, pageWords.pageId)).innerJoin(pageContents, eq(pageContents.id, pages.contentId))
      .where(and(eq(pages.wikiId, element.wikiId), isNull(pages.deletedAt), sql`${pageWords.elements} && ${sql.param(names)}::text[]`))
    return fields.map((_, index) => row![`f${index}`]!)
  }

  /** What a screen needs to show an element under a name, which keeps its CSS to itself. */
  async function show(element: ElementRow, { label, about, fields, content, document, css }: Pick<ElementContent, 'label' | 'about' | 'fields' | 'css'> & { content: boolean; document: PageDocument }, as = element.name): Promise<ShownElement> {
    return { template: { name: as, label, about, fields, content, document, ...(as !== element.name && { formerNames: [element.name] }) }, css: await sheetOf(as, css) }
  }
  const showVersion = (element: ElementRow, version: VersionRow, as?: string) => show(element, { ...version, fields: version.fields as Field[], document: version.document as PageDocument }, as)

  const CIRCLE = 'This element would contain itself, directly or through another one.'
  async function closesCircle(queries: Queries, element: ElementRow, uses: string[]): Promise<boolean> {
    return uses.length > 0 && reachable(uses, await readGraph(queries, element.wikiId)).has(element.name)
  }

  async function find(actor: Actor | null, wikiId: string, name: string) {
    const entry = await enter(db, actor, wikiId, 'manage')
    const element = await findElement(db, wikiId, name)
    const [version, [draft], drafts, pagesOf] = await Promise.all([
      findVersion(db, element.id, { id: element.versionId }),
      db.select().from(elementDrafts).where(and(eq(elementDrafts.elementId, element.id), eq(elementDrafts.accountId, actor!.accountId))),
      elementDraftsOn(db, wikiId), countPages(db, wikiId),
    ])
    const own = draft ? { label: draft.label, about: draft.about, fields: draft.fields as Field[], code: draft.code, css: draft.css, base: draft.baseId, saved: draft.saved } : null
    return {
      entry, element, version,
      found: {
        element: { name: element.name, versionId: version.id, number: version.number, ...contentOfVersion(version) },
        draft: own,
        newer: own && own.base !== version.id ? await joined(db, own.base, version, own) : null,
        cssOff: cssOffOf(entry.wiki),
        others: drafts.filter((row) => row.elementId === element.id && row.accountId !== actor!.accountId).map(({ username, at }) => ({ username, at })),
        pages: pagesOf(element.name),
      },
    }
  }

  async function check({ entry, element, version, found }: Awaited<ReturnType<typeof find>>, content: ElementContent, as?: string): Promise<ElementEdit> {
    const { problems, hints, images, finished } = await examine(entry.wiki.id, element, version.uses, content)
    return { ...found, problems, hints, images: await imageStates(db, entry, images.slice(0, MOST_IMAGES)), shown: finished && await show(element, finished, as) }
  }

  /** Makes something the version that pages show. The wiki has to be locked. */
  async function addVersion(tx: Queries, actor: Actor | null, element: ElementRow, number: number, version: Omit<typeof elementVersions.$inferInsert, 'id' | 'elementId' | 'number'>): Promise<{ number: number; pages: number }> {
    const [id, at] = [randomUUID(), context.now()]
    await tx.insert(elementVersions).values({ ...version, id, elementId: element.id, number, authorId: actor!.accountId, createdAt: at })
    await tx.update(elements).set({ versionId: id }).where(eq(elements.id, element.id))
    await writeLog(tx, { wikiId: element.wikiId, actor, action: 'element-published', details: { element: version.label, name: element.name, number, ...(version.note && { note: version.note }) }, at })
    return { number, pages: (await countPages(tx, element.wikiId))(element.name) }
  }

  return {
    /** An element with what the person changed in it so far. */
    async edit(actor: Actor | null, wikiId: string, name: string): Promise<ElementEdit> {
      const all = await find(actor, wikiId, name)
      return check(all, all.found.draft ?? all.found.element)
    },

    /** What publishing the draft would change, together with what someone else published in the meantime. */
    async review(actor: Actor | null, wikiId: string, name: string): Promise<ElementReview> {
      const all = await find(actor, wikiId, name)
      const { element, draft, newer } = all.found
      const content = newer?.content ?? draft ?? element
      const [edit, before, code, css] = await Promise.all([check(all, content, 'shown-after-publishing'), showVersion(all.element, all.version, 'shown-before-publishing'), content.code === element.code ? [] : heavy.lines(element.code, content.code), content.css === element.css ? [] : heavy.lines(element.css, content.css)])
      const removed = element.fields.filter(({ name }) => !content.fields.some((field) => field.name === name))
      const filled = await countFilled(all.element, removed.map(({ name }) => name))
      const removedFields = removed.map(({ name, label }, index) => ({ name, label, pages: filled[index]! }))
      return { ...edit, changed: changedElementParts(element, content), code, css, removedFields, before, after: edit.shown }
    },

    /** Looks for mistakes in something that is not saved, and returns what a page would need to show it. */
    async tryOut(actor: Actor | null, wikiId: string, name: string, input: ElementContent): Promise<Pick<ElementEdit, 'problems' | 'hints' | 'shown'>> {
      await enter(db, actor, wikiId, 'manage')
      await countAttempt(context, { key: `element-tries:${actor!.accountId}`, count: MOST_TRIES, period: HOUR })
      const element = await findElement(db, wikiId, name)
      const content = looseContent(input)
      const version = await findVersion(db, element.id, { id: element.versionId })
      const { problems, hints, finished } = await examine(wikiId, element, version.uses, content)
      return { problems, hints, shown: finished && await show(element, finished) }
    },

    /** Keeps what someone changed, mistakes included. Returns what to give next time as `saved`. */
    async saveDraft(actor: Actor | null, wikiId: string, name: string, input: ElementDraft): Promise<{ saved: number }> {
      await enter(db, actor, wikiId, 'manage')
      const content = looseContent(input)
      await countAttempt(context, { key: `element-drafts:${actor!.accountId}`, count: MOST_SAVES, period: HOUR })
      return change(actor, wikiId, async (tx) => {
        const element = await findElement(tx, wikiId, name)
        const own = and(eq(elementDrafts.elementId, element.id), eq(elementDrafts.accountId, actor!.accountId))
        const [[draft], base, current] = await Promise.all([
          tx.select({ saved: elementDrafts.saved }).from(elementDrafts).where(own), findVersion(tx, element.id, { id: input.base }), findVersion(tx, element.id, { id: element.versionId }),
        ])
        if ((draft?.saved ?? 0) !== input.saved) throw new Problem('draft-changed', 'You changed this element in another window in the meantime. Save again to keep what is here, or load this page again to continue from there.', { details: { saved: draft?.saved ?? 0 } })
        if ([base, current].some((version) => changedElementParts(contentOfVersion(version), content).length === 0)) {
          await tx.delete(elementDrafts).where(own)
          return { saved: 0 }
        }
        const row = { ...content, baseId: base.id, saved: draft ? draft.saved + 1 : firstSave(), updatedAt: context.now() }
        await tx.insert(elementDrafts).values({ elementId: element.id, accountId: actor!.accountId, ...row }).onConflictDoUpdate({ target: [elementDrafts.elementId, elementDrafts.accountId], set: row })
        return { saved: row.saved }
      })
    },

    async discardDraft(actor: Actor | null, wikiId: string, name: string): Promise<void> {
      await change(actor, wikiId, async (tx) => {
        const element = await findElement(tx, wikiId, name)
        await tx.delete(elementDrafts).where(and(eq(elementDrafts.elementId, element.id), eq(elementDrafts.accountId, actor!.accountId)))
      })
    },

    /** Makes something what pages show. It must not have a mistake. `base` is the version the person started from. */
    async publish(actor: Actor | null, wikiId: string, name: string, input: ElementContent & { base: string; note: string }): Promise<{ number: number; pages: number }> {
      await enter(db, actor, wikiId, 'manage')
      const content = looseContent(input)
      const note = checkLine('note', input.note, { min: 0, max: MOST_NOTE })
      await countChange(actor)
      const before = await findElement(db, wikiId, name)
      const { problems, finished } = await examine(wikiId, before, (await findVersion(db, before.id, { id: before.versionId })).uses, content)
      if (!finished) throw new Problem('invalid', problems[0]!.line ? `Line ${problems[0]!.line}: ${problems[0]!.message}` : problems[0]!.message, { field: problems[0]!.part, details: { problems } })
      return change(actor, wikiId, async (tx) => {
        const element = await findElement(tx, wikiId, name)
        const [base, current] = await Promise.all([findVersion(tx, element.id, { id: input.base }), findVersion(tx, element.id, { id: element.versionId })])
        if (base.id !== current.id) throw new Problem('element-published', 'Someone else published this element in the meantime.', { details: { ...await joined(tx, base.id, current, content) } })
        if (changedElementParts(contentOfVersion(current), contentOfVersion(finished)).length === 0) throw invalid('code', 'Nothing is different from what pages show now.')
        if (await closesCircle(tx, element, finished.uses)) throw invalid('code', CIRCLE)
        const result = await addVersion(tx, actor, element, current.number + 1, { ...finished, note })
        await tx.delete(elementDrafts).where(and(eq(elementDrafts.elementId, element.id), eq(elementDrafts.accountId, actor!.accountId)))
        return result
      })
    },

    /** The versions of an element, the newest first. */
    async versions(actor: Actor | null, wikiId: string, name: string, { before }: { before?: number } = {}): Promise<{ label: string; name: string; versions: ElementVersionEntry[]; more: boolean }> {
      await enter(db, actor, wikiId, 'manage')
      const element = await findElement(db, wikiId, name)
      const rows = await db.select({ number: elementVersions.number, note: elementVersions.note, at: elementVersions.createdAt, label: elementVersions.label, author: authorColumns }).from(elementVersions).leftJoin(accounts, eq(accounts.id, elementVersions.authorId))
        .where(and(eq(elementVersions.elementId, element.id), before && Number.isInteger(before) && Math.abs(before) < 2 ** 31 ? lt(elementVersions.number, before) : undefined))
        .orderBy(desc(elementVersions.number)).limit(PAGE_SIZE + 1)
      const current = await findVersion(db, element.id, { id: element.versionId })
      return { label: current.label, name: element.name, versions: rows.slice(0, PAGE_SIZE).map(({ author, label: _, ...row }) => ({ ...row, author: author && authorOf(author) })), more: rows.length > PAGE_SIZE }
    },

    /** One version, and what is different in the one that pages show now. */
    async version(actor: Actor | null, wikiId: string, name: string, number: number): Promise<{ name: string; current: boolean; note: string; at: Date; content: ElementContent; changed: ElementPart[]; shown: ShownElement }> {
      await enter(db, actor, wikiId, 'manage')
      const element = await findElement(db, wikiId, name)
      const [version, current] = await Promise.all([findVersion(db, element.id, { number }), findVersion(db, element.id, { id: element.versionId })])
      const content = contentOfVersion(version)
      return {
        name: element.name, current: version.id === current.id, note: version.note, at: version.createdAt, content, changed: changedElementParts(contentOfVersion(current), content), shown: await showVersion(element, version),
      }
    },

    /** Publishes an earlier version again. Drafts stay as they are. */
    async bringBack(actor: Actor | null, wikiId: string, name: string, number: number): Promise<{ number: number; pages: number }> {
      await enter(db, actor, wikiId, 'manage')
      await countChange(actor)
      return change(actor, wikiId, async (tx) => {
        const element = await findElement(tx, wikiId, name)
        const [old, current] = await Promise.all([findVersion(tx, element.id, { number }), findVersion(tx, element.id, { id: element.versionId })])
        if (changedElementParts(contentOfVersion(current), contentOfVersion(old)).length === 0) throw invalid('number', 'Pages already show what this version has.')
        if (await closesCircle(tx, element, old.uses)) throw new Problem('element-circle', 'An element in this version uses this element by now, so it would contain itself.')
        const { id: _, elementId: __, number: ___, note: ____, ...rest } = old
        return addVersion(tx, actor, element, current.number + 1, { ...rest, note: `Version ${number} again` })
      })
    },
  }
}

