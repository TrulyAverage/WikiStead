import { randomInt, randomUUID } from 'node:crypto'
import { type Queries, schema } from '@wikistead/db'
import { changedSettings, checkTheme, mergeThemes, type ThemeMerge, themeSettings, type ThemeValues } from '@wikistead/theme'
import { and, asc, desc, eq, inArray, isNull, lt } from 'drizzle-orm'
import { type Entry, enter, writeLog } from './access.ts'
import { imageName } from './content.ts'
import { type Actor, type Context, HOUR } from './context.ts'
import { visibleFiles } from './files.ts'
import { checkLine } from './names.ts'
import { categoryOfPage } from './page-access.ts'
import type { Permissions } from './permissions.ts'
import { invalid, Problem } from './problem.ts'
import { countAttempt } from './rate-limits.ts'
import { type Author, authorColumns, authorOf } from './revise.ts'
import type { ThemeChange } from './themes.ts'

const { accounts, categories, files, members, pages, themeDrafts, themes, themeVersions } = schema

export const MOST_NOTE = 200
const PAGE_SIZE = 50
const MOST_SAVES = 1500
/** Room to count up from, within what the database can store. */
const MOST_START = 1_000_000_000

/** What someone changed in a theme and has not published yet. */
export interface ThemeDraft {
  values: ThemeValues
  /** The version it started from. */
  base: string
  /** Changes each time the draft is saved. Without a draft it is 0. */
  saved: number
}

/** Whether everyone who can see the wiki sees an image. */
export type ImageState = 'ok' | 'missing' | 'limited'

/** A version someone else published, joined with what the person changed. */
export interface NewerTheme extends ThemeMerge {
  by: string | null
  versionId: string
}

export interface ThemeEdit {
  theme: { id: string; name: string; versionId: string; number: number; values: ThemeValues }
  draft: ThemeDraft | null
  /** What someone else published since the draft was started. */
  newer: NewerTheme | null
  /** Who else has a draft. */
  others: { username: string; at: Date }[]
  /** Every image in the theme or the draft. */
  images: Record<string, ImageState>
}

export interface ThemeVersion {
  id: string
  number: number
  note: string
  at: Date
  /** Null for the theme a wiki started with. */
  author: Author | null
  values: ThemeValues
  /** The settings that differ from the version before. */
  changed: string[]
}

const noVersion = () => new Problem('no-version', 'There is no such version of this theme.')

function checkValues(values: unknown): ThemeValues {
  const result = checkTheme(values)
  if (!result.ok) throw invalid(result.problems[0]!.setting, result.problems[0]!.message)
  return result.values
}

const imagesIn = (...themes: ThemeValues[]) => [...new Set(themes.flatMap((values) => Object.keys(themeSettings).filter((name) => themeSettings[name]!.kind === 'image').map((name) => String(values[name] ?? ''))))].filter((name) => name !== '')

/** People whose drafts count. Someone who may no longer manage the wiki keeps theirs, out of reach. */
const MANAGERS = ['admin', 'owner'] as const

export const draftsOn = (queries: Queries, wikiId: string) => queries.select({ themeId: themeDrafts.themeId, accountId: themeDrafts.accountId, username: accounts.username, at: themeDrafts.updatedAt }).from(themeDrafts)
  .innerJoin(themes, eq(themes.id, themeDrafts.themeId)).innerJoin(accounts, eq(accounts.id, themeDrafts.accountId))
  .innerJoin(members, and(eq(members.wikiId, themes.wikiId), eq(members.accountId, themeDrafts.accountId), inArray(members.role, [...MANAGERS])))
  .where(eq(themes.wikiId, wikiId)).orderBy(asc(accounts.username))

/** Changing a theme: everyone works on a draft of their own, and publishing makes it a version that readers see. */
export function createThemeDrafts(context: Context, change: ThemeChange, findTheme: (queries: Queries, wikiId: string, id: string) => Promise<typeof themes.$inferSelect>) {
  const { db } = context
  const countChange = (actor: Actor | null) => countAttempt(context, { key: `themes:${actor!.accountId}`, count: 200, period: HOUR })

  async function findVersion(queries: Queries, themeId: string, where: { id: string } | { number: number }) {
    const wanted = 'id' in where ? (/^[0-9a-f-]{36}$/.test(where.id) ? eq(themeVersions.id, where.id) : null)
      : Number.isInteger(where.number) && where.number > 0 && where.number < 2 ** 31 ? eq(themeVersions.number, where.number) : null
    const [version] = wanted ? await queries.select().from(themeVersions).where(and(eq(themeVersions.themeId, themeId), wanted)) : []
    if (!version) throw noVersion()
    return { ...version, values: version.values as ThemeValues }
  }

  async function joined(queries: Queries, baseId: string, current: Awaited<ReturnType<typeof findVersion>>, values: ThemeValues): Promise<NewerTheme> {
    const base = await findVersion(queries, current.themeId, { id: baseId })
    const [author] = current.authorId ? await queries.select(authorColumns).from(accounts).where(eq(accounts.id, current.authorId)) : []
    return { by: author ? authorOf(author).name : null, versionId: current.id, ...mergeThemes(base.values, values, current.values) }
  }

  async function statesOf(entry: Entry, names: string[]): Promise<Record<string, ImageState>> {
    if (names.length === 0) return {}
    const stored = new Map(names.map((name) => [name, imageName(name)]))
    // Whoever has the lowest role that can see the wiki sees the least.
    const reader: Entry = { ...entry, role: (entry.wiki.permissions as Permissions).view, block: null }
    const find = (who: Entry | null) => db.select({ name: files.name }).from(files).leftJoin(pages, eq(pages.id, files.pageId)).leftJoin(categories, categoryOfPage)
      .where(and(eq(files.wikiId, entry.wiki.id), isNull(files.deletedAt), inArray(files.name, [...stored.values()]), who ? visibleFiles(who) : undefined))
    const [all, open] = await Promise.all([find(null), find(reader)])
    const has = (rows: { name: string }[], name: string) => rows.some((row) => row.name === stored.get(name))
    return Object.fromEntries(names.map((name) => [name, has(open, name) ? 'ok' : has(all, name) ? 'limited' : 'missing']))
  }

  /** Makes values the version that readers see. The wiki has to be locked. */
  async function addVersion(tx: Queries, actor: Actor | null, theme: typeof themes.$inferSelect, current: number, values: ThemeValues, note: string): Promise<{ number: number }> {
    const [id, number, at] = [randomUUID(), current + 1, context.now()]
    await tx.insert(themeVersions).values({ id, themeId: theme.id, number, values, note, authorId: actor!.accountId, createdAt: at })
    await tx.update(themes).set({ versionId: id }).where(eq(themes.id, theme.id))
    await writeLog(tx, { wikiId: theme.wikiId, actor, action: 'theme-published', details: { theme: theme.name, number, ...(note && { note }) }, at })
    return { number }
  }

  return {
    /** A theme with what the person changed in it so far. */
    async edit(actor: Actor | null, wikiId: string, themeId: string): Promise<ThemeEdit> {
      const entry = await enter(db, actor, wikiId, 'manage')
      const theme = await findTheme(db, wikiId, themeId)
      const [version, [draft], drafts] = await Promise.all([
        findVersion(db, themeId, { id: theme.versionId }),
        db.select().from(themeDrafts).where(and(eq(themeDrafts.themeId, themeId), eq(themeDrafts.accountId, actor!.accountId))),
        draftsOn(db, wikiId),
      ])
      return {
        theme: { id: theme.id, name: theme.name, versionId: version.id, number: version.number, values: version.values },
        draft: draft ? { values: draft.values, base: draft.baseId, saved: draft.saved } : null,
        newer: draft && draft.baseId !== version.id ? await joined(db, draft.baseId, version, draft.values) : null,
        others: drafts.filter((row) => row.themeId === themeId && row.accountId !== actor!.accountId).map(({ username, at }) => ({ username, at })),
        images: await statesOf(entry, imagesIn(version.values, draft?.values ?? {})),
      }
    },

    async images(actor: Actor | null, wikiId: string, names: string[]): Promise<Record<string, ImageState>> {
      return statesOf(await enter(db, actor, wikiId, 'manage'), names.slice(0, 10))
    },

    /** Keeps what someone changed. Returns what to give next time as `saved`. */
    async saveDraft(actor: Actor | null, wikiId: string, themeId: string, input: ThemeDraft): Promise<{ saved: number }> {
      await enter(db, actor, wikiId, 'manage')
      const values = checkValues(input.values)
      await countAttempt(context, { key: `theme-drafts:${actor!.accountId}`, count: MOST_SAVES, period: HOUR })
      return change(actor, wikiId, async (tx) => {
        const theme = await findTheme(tx, wikiId, themeId)
        const own = and(eq(themeDrafts.themeId, themeId), eq(themeDrafts.accountId, actor!.accountId))
        const [[draft], base, current] = await Promise.all([
          tx.select({ saved: themeDrafts.saved }).from(themeDrafts).where(own), findVersion(tx, themeId, { id: input.base }), findVersion(tx, themeId, { id: theme.versionId }),
        ])
        if ((draft?.saved ?? 0) !== input.saved) throw new Problem('draft-changed', 'You changed this theme in another window in the meantime. Save again to keep what is here, or load this page again to continue from there.', { details: { saved: draft?.saved ?? 0 } })
        if ([base, current].some((version) => changedSettings(version.values, values).length === 0)) {
          await tx.delete(themeDrafts).where(own)
          return { saved: 0 }
        }
        // A new draft starts at any number, so that a window from before an earlier one was thrown away is told apart.
        const row = { values, baseId: base.id, saved: draft ? draft.saved + 1 : randomInt(1, MOST_START), updatedAt: context.now() }
        await tx.insert(themeDrafts).values({ themeId, accountId: actor!.accountId, ...row }).onConflictDoUpdate({ target: [themeDrafts.themeId, themeDrafts.accountId], set: row })
        return { saved: row.saved }
      })
    },

    async discardDraft(actor: Actor | null, wikiId: string, themeId: string): Promise<void> {
      await change(actor, wikiId, async (tx) => {
        await findTheme(tx, wikiId, themeId)
        await tx.delete(themeDrafts).where(and(eq(themeDrafts.themeId, themeId), eq(themeDrafts.accountId, actor!.accountId)))
      })
    },

    /** Makes values the look that readers see. `base` is the version the person started from. */
    async publish(actor: Actor | null, wikiId: string, themeId: string, input: { values: ThemeValues; base: string; note: string }): Promise<{ number: number }> {
      await enter(db, actor, wikiId, 'manage')
      const values = checkValues(input.values)
      const note = checkLine('note', input.note, { min: 0, max: MOST_NOTE })
      await countChange(actor)
      return change(actor, wikiId, async (tx) => {
        const theme = await findTheme(tx, wikiId, themeId)
        const [base, current] = await Promise.all([findVersion(tx, themeId, { id: input.base }), findVersion(tx, themeId, { id: theme.versionId })])
        if (base.id !== current.id) {
          throw new Problem('theme-published', 'Someone else published this theme in the meantime.', { details: { ...await joined(tx, base.id, current, values) } })
        }
        if (changedSettings(current.values, values).length === 0) throw invalid('values', 'Nothing is different from what readers see now.')
        const result = await addVersion(tx, actor, theme, current.number, values, note)
        await tx.delete(themeDrafts).where(and(eq(themeDrafts.themeId, themeId), eq(themeDrafts.accountId, actor!.accountId)))
        return result
      })
    },

    /** The versions of a theme, the newest first. */
    async versions(actor: Actor | null, wikiId: string, themeId: string, { before }: { before?: number } = {}): Promise<{ versions: ThemeVersion[]; more: boolean }> {
      await enter(db, actor, wikiId, 'manage')
      await findTheme(db, wikiId, themeId)
      const rows = await db.select({ version: themeVersions, author: authorColumns }).from(themeVersions).leftJoin(accounts, eq(accounts.id, themeVersions.authorId))
        .where(and(eq(themeVersions.themeId, themeId), before && Number.isInteger(before) && Math.abs(before) < 2 ** 31 ? lt(themeVersions.number, before) : undefined))
        .orderBy(desc(themeVersions.number)).limit(PAGE_SIZE + 1)
      return {
        versions: rows.slice(0, PAGE_SIZE).map(({ version, author }, index) => ({
          id: version.id, number: version.number, note: version.note, at: version.createdAt, author: author && authorOf(author), values: version.values,
          changed: rows[index + 1] ? changedSettings(rows[index + 1]!.version.values, version.values) : [],
        })),
        more: rows.length > PAGE_SIZE,
      }
    },

    /** Publishes the values of an earlier version again. Drafts stay as they are. */
    async bringBack(actor: Actor | null, wikiId: string, themeId: string, number: number): Promise<{ number: number }> {
      await enter(db, actor, wikiId, 'manage')
      await countChange(actor)
      return change(actor, wikiId, async (tx) => {
        const theme = await findTheme(tx, wikiId, themeId)
        const [old, current] = await Promise.all([findVersion(tx, themeId, { number }), findVersion(tx, themeId, { id: theme.versionId })])
        if (changedSettings(current.values, old.values).length === 0) throw invalid('number', 'Readers already see what this version looks like.')
        return addVersion(tx, actor, theme, current.number, old.values, `Version ${number} again`)
      })
    },
  }
}
