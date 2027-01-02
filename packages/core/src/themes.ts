import { randomUUID } from 'node:crypto'
import { type Queries, schema } from '@wikistead/db'
import { allValues, checkTheme, fontsOf, type Logo, logoOf, STARTERS, type StarterName, themeCss, type ThemeValues } from '@wikistead/theme'
import { fontFaces } from '@wikistead/theme/font-files'
import { and, asc, count, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'
import { type Entry, enter, writeLog } from './access.ts'
import { type Actor, type Context, HOUR } from './context.ts'
import type { Heavy } from './heavy.ts'
import { checkLine } from './names.ts'
import { cssOffOf, type Suspension } from './operator.ts'
import { parseCategory } from './page-names.ts'
import { can } from './permissions.ts'
import { invalid, Problem, violatedConstraint } from './problem.ts'
import { countAttempt } from './rate-limits.ts'
import { createThemeDrafts, draftsOn } from './theme-drafts.ts'
import { createThemeFiles } from './theme-files.ts'
import type { Comparison, Content, Merge, ThemeRef } from './versions.ts'

const { categories, pageContents, pages, themes, themeVersions, wikis } = schema

export const MOST_THEMES = 50
export const MOST_THEME_NAME = 60

/** What a page looks like. */
export interface Look {
  /** Null for someone who may not see the wiki as a whole. */
  id: string | null
  name: string | null
  /** The version whose CSS belongs to it. Null if it needs none. */
  css: string | null
  /** Whether the theme has CSS that someone wrote, and no operator switched that off. It only counts on pages. */
  own: boolean
  /** The color behind the text, for telling whether other colors can be read on it. */
  paper: string
  logo: Logo | null
}

export interface ThemeEntry {
  id: string
  name: string
  adminsOnly: boolean
  versionId: string
  values: ThemeValues
  /** Whether it has CSS that someone wrote. */
  css: boolean
  usedBy: { wiki: boolean; categories: string[]; pages: number }
  /** Who has changes that are not published. */
  drafts: string[]
}

/** A theme that someone can choose for a page. */
export interface ThemeOffer {
  id: string
  name: string
  versionId: string
  values: ThemeValues
  /** Whether it has CSS that someone wrote. */
  css: boolean
}

const hasCss = sql<boolean>`${themeVersions.css} <> ''`

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/
const noTheme = () => new Problem('no-theme', 'There is no such theme here. Someone may have removed it.')
export const themeLimit = () => new Problem('theme-limit', `A wiki can have ${MOST_THEMES} themes. Remove one that nobody uses first.`)
export const nameTaken = (error: unknown) => (violatedConstraint(error) === 'themes_name' ? invalid('name', 'There is already a theme with this name.') : error)
export const checkThemeName = (name: string) => checkLine('name', name, { min: 1, max: MOST_THEME_NAME })

/** The values of a finished theme without those that say the same as the default. */
function valuesOf(name: StarterName): ThemeValues {
  const result = checkTheme(STARTERS[name].values)
  if (!result.ok) throw new Error(`The theme ${name} has a mistake.`)
  return result.values
}

/** Adds a theme. The wiki has to be locked or new. */
export async function insertTheme(context: Pick<Context, 'now'>, tx: Queries, wikiId: string, { name, values, authorId }: { name: string; values: ThemeValues; authorId: string | null }): Promise<string> {
  const versionId = randomUUID()
  const [theme] = await tx.insert(themes).values({ wikiId, name, versionId, createdAt: context.now() }).returning({ id: themes.id })
  await tx.insert(themeVersions).values({ id: versionId, themeId: theme!.id, number: 1, values, authorId, createdAt: context.now() })
  return theme!.id
}

/** Gives a new wiki the theme it starts with. */
export async function addFirstTheme(context: Pick<Context, 'now'>, tx: Queries, wikiId: string): Promise<void> {
  const { label, values } = STARTERS.standard
  await tx.update(wikis).set({ themeId: await insertTheme(context, tx, wikiId, { name: label, values, authorId: null }) }).where(eq(wikis.id, wikiId))
}

export async function findTheme(queries: Queries, wikiId: string, id: string): Promise<typeof themes.$inferSelect> {
  const [theme] = UUID.test(id) ? await queries.select().from(themes).where(and(eq(themes.id, id), eq(themes.wikiId, wikiId))) : []
  if (!theme) throw noTheme()
  return theme
}

/**
 * The theme of a page: its own, or that of its category, or that of the wiki. One that was removed does not count.
 * `theme` is the page's own, as far as the person may know it.
 */
export async function chooseLook(
  queries: Queries, { wiki, role }: Pick<Entry, 'wiki' | 'role'>, { category, theme }: { category: string; theme: string | null },
): Promise<{ look: Look; theme: string | null; from: 'page' | 'category' | 'wiki' }> {
  const [row] = category === '' ? [] : await queries.select({ id: categories.themeId }).from(categories).where(and(eq(categories.wikiId, wiki.id), eq(categories.name, category)))
  const wanted = [{ id: theme, from: 'page' as const }, { id: row?.id ?? null, from: 'category' as const }, { id: wiki.themeId, from: 'wiki' as const }]
  const ids = wanted.flatMap(({ id }) => id ?? [])
  const found = ids.length === 0 ? [] : await queries.select({ id: themes.id, name: themes.name, css: themes.versionId, own: hasCss, values: themeVersions.values }).from(themes)
    .innerJoin(themeVersions, eq(themeVersions.id, themes.versionId)).where(and(eq(themes.wikiId, wiki.id), inArray(themes.id, ids)))
  const from = wanted.find(({ id }) => found.some((theme) => theme.id === id)) ?? wanted[2]!
  const chosen = found.find(({ id }) => id === from.id)
  const values = (chosen?.values ?? {}) as ThemeValues
  const own = chosen !== undefined && chosen.own && wiki.cssOffAt === null
  const known = chosen && can(role, 'view', wiki.permissions)
  return {
    look: { id: known ? chosen.id : null, name: known ? chosen.name : null, css: chosen && (own || themeCss(values) !== '') ? chosen.css : null, own, paper: String(allValues(values).paper), logo: logoOf(values) },
    theme: known && from.from === 'page' ? chosen.id : null, from: from.from,
  }
}

/**
 * Settles the theme in what someone wants to save. A theme that was removed meanwhile counts as none. One that is kept
 * for admins can stay on a page, but only they can choose it. `before` is the theme of the version they started from.
 */
export async function settleTheme(queries: Queries, { wiki, role }: Pick<Entry, 'wiki' | 'role'>, content: Content, before: string | null): Promise<Content> {
  if (content.theme === before) return content
  const found = await queries.select({ id: themes.id, adminsOnly: themes.adminsOnly }).from(themes)
    .where(and(eq(themes.wikiId, wiki.id), inArray(themes.id, [content.theme, before].filter((id) => id !== null))))
  const chosen = found.find(({ id }) => id === content.theme)
  if (chosen?.adminsOnly && !can(role, 'manage', wiki.permissions)) throw invalid('theme', 'Only admins can choose this theme. Choose another one.')
  // Otherwise saving a page whose theme was removed would count as a change.
  return { ...content, theme: chosen?.id ?? (found.some(({ id }) => id === before) ? null : before) }
}

/** A theme, or the two that people have to choose from. */
export type ThemeChoice = string | null | { mine: ThemeRef; theirs: ThemeRef }

async function namesOf(queries: Queries, { wiki, role }: Pick<Entry, 'wiki' | 'role'>, ids: (string | null)[]): Promise<ThemeRef[]> {
  const wanted = ids.filter((id) => id !== null)
  const found = wanted.length === 0 || !can(role, 'view', wiki.permissions) ? [] : await queries.select({ id: themes.id, name: themes.name }).from(themes).where(and(eq(themes.wikiId, wiki.id), inArray(themes.id, wanted)))
  return ids.map((id) => ({ id, name: found.find((theme) => theme.id === id)?.name ?? null }))
}

export async function nameChoice(queries: Queries, entry: Pick<Entry, 'wiki' | 'role'>, theme: (Merge & { ok: false })['theme']): Promise<ThemeChoice> {
  if (theme === null || typeof theme === 'string') return theme
  const [mine, theirs] = await namesOf(queries, entry, [theme.mine, theme.theirs])
  return { mine: mine!, theirs: theirs! }
}

/** Adds the names of the themes to a comparison. */
export async function nameThemes(queries: Queries, entry: Pick<Entry, 'wiki' | 'role'>, comparison: Comparison): Promise<Comparison> {
  if (!comparison.theme) return comparison
  const [before, after] = await namesOf(queries, entry, [comparison.theme.before.id, comparison.theme.after.id])
  return { ...comparison, theme: { before: before!, after: after! } }
}

/** Saves what belongs to a category. A category without rules and without a theme needs no row. */
export async function saveCategory(tx: Queries, wikiId: string, name: string, change: { overrides?: Record<string, string>; themeId?: string | null }): Promise<void> {
  await tx.insert(categories).values({ wikiId, name, ...change }).onConflictDoUpdate({ target: [categories.wikiId, categories.name], set: change })
  await tx.delete(categories).where(and(eq(categories.wikiId, wikiId), eq(categories.name, name), isNull(categories.themeId), sql`${categories.overrides} = '{}'::jsonb`))
}

/** Runs a change to the themes of a wiki. */
export type ThemeChange = <Result>(actor: Actor | null, wikiId: string, run: (tx: Queries, entry: Entry) => Promise<Result>) => Promise<Result>

/** Which part of a theme a style sheet has. A `sample` counts for one class only, and a `preview` is a sample with its CSS. */
export type ThemeSheet = 'all' | 'controls' | 'sample' | 'preview'
const MOST_SHEETS = 50

/** CSS is checked by `publishing` before it is published, and by `reading` for those who look at pages. */
export function createThemes(context: Context, publishing: Heavy, reading: Heavy) {
  const { db } = context
  /** Style sheets that were asked for last. They never change. */
  const finished = new Map<string, string>()

  /** Only one change at a time, so that nobody gets past a limit. */
  const change: ThemeChange = (actor, wikiId, run) =>
    db.transaction(async (tx) => run(tx, await enter(tx, actor, wikiId, 'manage', { lock: true }))).catch((error) => { throw nameTaken(error) })

  return {
    ...createThemeDrafts(context, publishing, change, findTheme),
    ...createThemeFiles(context, publishing),

    /** All themes with what uses them, and every category with its theme. */
    async list(actor: Actor | null, wikiId: string): Promise<{ themes: ThemeEntry[]; categories: { name: string; theme: string | null }[]; cssOff: Suspension | null }> {
      const { wiki } = await enter(db, actor, wikiId, 'manage')
      const [found, chosen, used, own, drafts] = await Promise.all([
        db.select({ id: themes.id, name: themes.name, adminsOnly: themes.adminsOnly, versionId: themes.versionId, values: themeVersions.values, css: hasCss }).from(themes)
          .innerJoin(themeVersions, eq(themeVersions.id, themes.versionId)).where(eq(themes.wikiId, wikiId)).orderBy(asc(themes.createdAt), asc(themes.id)),
        db.select({ name: categories.name, theme: categories.themeId }).from(categories).where(eq(categories.wikiId, wikiId)),
        db.selectDistinct({ name: pages.category }).from(pages).where(and(eq(pages.wikiId, wikiId), isNull(pages.deletedAt))),
        db.select({ theme: pageContents.themeId, pages: count() }).from(pages).innerJoin(pageContents, eq(pageContents.id, pages.contentId))
          .where(and(eq(pages.wikiId, wikiId), isNull(pages.deletedAt), isNotNull(pageContents.themeId))).groupBy(pageContents.themeId),
        draftsOn(db, wikiId),
      ])
      const themeOf = new Map([...used.map(({ name }) => [name, null] as const), ...chosen.map(({ name, theme }) => [name, theme] as const)])
      return {
        themes: found.map((theme) => ({
          ...theme, values: theme.values as ThemeValues,
          usedBy: { wiki: wiki.themeId === theme.id, categories: chosen.filter((category) => category.theme === theme.id).map(({ name }) => name).sort(), pages: own.find((row) => row.theme === theme.id)?.pages ?? 0 },
          drafts: drafts.filter(({ themeId }) => themeId === theme.id).map(({ username }) => username),
        })),
        categories: [...themeOf].filter(([name]) => name !== '').sort(([a], [b]) => a.localeCompare(b, 'en')).map(([name, theme]) => ({ name, theme })),
        cssOff: cssOffOf(wiki),
      }
    },

    /**
     * The themes someone can choose for a page, and what it looks like without one of its own. `theme` is the one it has
     * now, which can stay although it may be kept for admins.
     */
    async choices(actor: Actor | null, wikiId: string, { category, theme }: { category: string; theme: string | null }): Promise<{ themes: ThemeOffer[]; usual: { from: 'category' | 'wiki'; look: Look } }> {
      const entry = await enter(db, actor, wikiId, 'view')
      const [found, { from, look }] = await Promise.all([
        db.select({ id: themes.id, name: themes.name, versionId: themes.versionId, values: themeVersions.values, css: hasCss, adminsOnly: themes.adminsOnly }).from(themes)
          .innerJoin(themeVersions, eq(themeVersions.id, themes.versionId)).where(eq(themes.wikiId, wikiId)),
        chooseLook(db, entry, { category, theme: null }),
      ])
      const manages = can(entry.role, 'manage', entry.wiki.permissions)
      return {
        themes: found.filter(({ id, adminsOnly }) => manages || !adminsOnly || id === theme).sort((a, b) => a.name.localeCompare(b.name, 'en')).map(({ adminsOnly: _, ...offer }) => ({ ...offer, css: offer.css && entry.wiki.cssOffAt === null }) as ThemeOffer),
        usual: { from: from === 'category' ? 'category' : 'wiki', look },
      }
    },

    /** Adds a copy of a finished theme. */
    async add(actor: Actor | null, wikiId: string, input: { from: string; name: string }): Promise<string> {
      await enter(db, actor, wikiId, 'manage')
      const name = checkThemeName(input.name)
      if (!Object.hasOwn(STARTERS, input.from)) throw invalid('from', 'Choose a theme to start from.')
      await countAttempt(context, { key: `themes:${actor!.accountId}`, count: 200, period: HOUR })
      return change(actor, wikiId, async (tx) => {
        const [found] = await tx.select({ themes: count() }).from(themes).where(eq(themes.wikiId, wikiId))
        if (found!.themes >= MOST_THEMES) throw themeLimit()
        const id = await insertTheme(context, tx, wikiId, { name, values: valuesOf(input.from as StarterName), authorId: actor!.accountId })
        await writeLog(tx, { wikiId, actor, action: 'theme-added', details: { theme: name }, at: context.now() })
        return id
      })
    },

    async change(actor: Actor | null, wikiId: string, themeId: string, input: { name?: string; adminsOnly?: boolean }): Promise<void> {
      await change(actor, wikiId, async (tx) => {
        const theme = await findTheme(tx, wikiId, themeId)
        const after: { name?: string; adminsOnly?: boolean } = {}
        if (input.name !== undefined && checkThemeName(input.name) !== theme.name) after.name = checkThemeName(input.name)
        if (input.adminsOnly !== undefined && input.adminsOnly !== theme.adminsOnly) after.adminsOnly = input.adminsOnly
        if (Object.keys(after).length === 0) return
        await tx.update(themes).set(after).where(eq(themes.id, themeId))
        await writeLog(tx, { wikiId, actor, action: 'theme-changed', details: { theme: theme.name, ...after }, at: context.now() })
      })
    },

    /** Removes a theme. Pages and categories with it then look like the rest of the wiki. */
    async remove(actor: Actor | null, wikiId: string, themeId: string): Promise<void> {
      await change(actor, wikiId, async (tx, { wiki }) => {
        const theme = await findTheme(tx, wikiId, themeId)
        if (wiki.themeId === themeId) throw new Problem('theme-in-use', 'The whole wiki uses this theme. Choose another one for it first.')
        const inCategories = await tx.select({ name: categories.name }).from(categories).where(and(eq(categories.wikiId, wikiId), eq(categories.themeId, themeId)))
        for (const { name } of inCategories) await saveCategory(tx, wikiId, name, { themeId: null })
        await tx.delete(themes).where(eq(themes.id, themeId))
        await writeLog(tx, { wikiId, actor, action: 'theme-removed', details: { theme: theme.name }, at: context.now() })
      })
    },

    /** Chooses the theme of a category, or of the whole wiki if `category` is null. Without a theme, a category looks like the wiki. */
    async choose(actor: Actor | null, wikiId: string, { category, theme: themeId }: { category: string | null; theme: string | null }): Promise<void> {
      await change(actor, wikiId, async (tx, { wiki }) => {
        if (category !== null && (category === '' || parseCategory(category) !== category)) throw invalid('category', 'Choose a category.')
        const theme = themeId === null ? null : await findTheme(tx, wikiId, themeId)
        if (category === null) {
          if (!theme) throw invalid('theme', 'Choose a theme.')
          if (wiki.themeId === theme.id) return
          await tx.update(wikis).set({ themeId: theme.id }).where(eq(wikis.id, wikiId))
        } else {
          const [row] = await tx.select({ theme: categories.themeId }).from(categories).where(and(eq(categories.wikiId, wikiId), eq(categories.name, category)))
          if ((row?.theme ?? null) === (theme?.id ?? null)) return
          await saveCategory(tx, wikiId, category, { themeId: theme?.id ?? null })
        }
        await writeLog(tx, { wikiId, actor, action: 'theme-chosen', details: { ...(category !== null && { category }), theme: theme?.name ?? null }, at: context.now() })
      })
    },

    /**
     * The style sheet of one version of a theme, which only changes if an operator switches its CSS off or on again.
     * `off` says that something is missing for that reason. Null if the wiki has no such version.
     */
    async css(wikiId: string, versionId: string, wanted: ThemeSheet = 'all'): Promise<{ css: string; off: boolean } | null> {
      if (!UUID.test(versionId)) return null
      const here = and(eq(themeVersions.id, versionId), eq(themes.wikiId, wikiId))
      const [version] = await db.select({ values: themeVersions.values, own: hasCss, offAt: wikis.cssOffAt }).from(themeVersions).innerJoin(themes, eq(themes.id, themeVersions.themeId)).innerJoin(wikis, eq(wikis.id, themes.wikiId)).where(here)
      if (!version) return null
      const off = version.own && version.offAt !== null && (wanted === 'all' || wanted === 'preview')
      const part = !off ? wanted : wanted === 'all' ? 'controls' : 'sample'
      const key = `${versionId} ${part}`
      let sheet = finished.get(key)
      if (sheet === undefined) {
        const values = version.values as ThemeValues
        const sample = part === 'sample' || part === 'preview' ? `sample-${versionId}` : undefined
        const withOwn = version.own && (part === 'all' || part === 'preview')
        const [source] = withOwn ? await db.select({ css: themeVersions.css }).from(themeVersions).where(eq(themeVersions.id, versionId)) : []
        const own = source ? await reading.css(source.css, { frame: sample }) : { css: '', fonts: [] }
        sheet = [...new Set([...fontsOf(values), ...own.fonts])].map(fontFaces).join('') + themeCss(values, sample) + own.css
      }
      finished.delete(key)
      finished.set(key, sheet)
      if (finished.size > MOST_SHEETS) finished.delete(finished.keys().next().value!)
      return { css: sheet, off }
    },
  }
}
