import { setImmediate } from 'node:timers/promises'
import { type Queries, schema } from '@wikistead/db'
import { and, eq, sql } from 'drizzle-orm'
import { enter } from './access.ts'
import { namesIn } from '@wikistead/elements'
import { searchableText } from './content.ts'
import { type Actor, type Context, MINUTE, type TransferContext } from './context.ts'
import { categoryOfPage, visiblePages } from './page-access.ts'
import type { PageRef } from './pages.ts'
import { countAttempt, networkOf } from './rate-limits.ts'
import type { Content } from './versions.ts'
import { indexOf, type Marked, markWords, queryOf } from './words.ts'

const { categories, pageContents, pages, pageWords } = schema

const PAGE_SIZE = 20
const MOST_PAGES = 10
const EXCERPT = 200
/** How many pages are prepared at a time. */
const GROUP = 20
/** After so many milliseconds of work, others get their turn. */
const TURN = 20

export interface SearchResult {
  page: PageRef
  title: Marked[]
  excerpt: Marked[]
  tags: string[]
}

export interface SearchResults {
  results: SearchResult[]
  /** How many pages match, also beyond the last one that can be shown. */
  total: number
  pages: number
}

const wordsIn = ({ title, tags, document }: Content) => indexOf({ title, tags, text: searchableText(document) })

/** Prepares the current text of a page for searching. Call this wherever a page gets another text. */
export async function saveWords(queries: Queries, pageId: string, contentId: string, content: Content): Promise<void> {
  const row = { contentId, words: sql`${wordsIn(content)}::text::tsvector`, elements: namesIn(content.document) }
  await queries.insert(pageWords).values({ pageId, ...row }).onConflictDoUpdate({ target: pageWords.pageId, set: row })
}

/** Prepares pages whose words are missing or out of date, on one wiki or on all. A wiki that is being restored has to be named. */
export async function fillWords(context: TransferContext, wikiId?: string): Promise<void> {
  let after = '00000000-0000-0000-0000-000000000000'
  while (true) {
    const rows = await context.db.select({ id: pages.id, contentId: pages.contentId, title: pageContents.title, tags: pageContents.tags, document: pageContents.document }).from(pages)
      .innerJoin(pageContents, eq(pageContents.id, pages.contentId)).leftJoin(pageWords, eq(pageWords.pageId, pages.id))
      .where(and(sql`${pages.id} > ${after}::uuid`, wikiId ? eq(pages.wikiId, wikiId) : sql`${pages.wikiId} not in (select id from wikis where status = 'restoring')`, sql`${pageWords.contentId} is distinct from ${pages.contentId}`))
      .orderBy(pages.id).limit(GROUP)
    if (rows.length === 0) return
    const ready: { id: string; content: string; words: string; elements: string[] }[] = []
    let start = performance.now()
    for (const { id, contentId, ...content } of rows) {
      ready.push({ id, content: contentId, words: wordsIn(content as Content), elements: namesIn((content as Content).document) })
      if (performance.now() - start < TURN) continue
      await setImmediate()
      start = performance.now()
    }
    // A page that someone is changing right now is left to them. The lock keeps older words from replacing newer ones.
    await context.db.execute(sql`
      with ready as (select * from jsonb_to_recordset(${JSON.stringify(ready)}::text::jsonb) as x(id uuid, content uuid, words text, elements text[])),
      current as (select p.id, p.content_id from pages p where p.id in (select id from ready) for no key update skip locked)
      insert into page_words (page_id, content_id, words, elements) select r.id, r.content, r.words::tsvector, r.elements from ready r join current c on c.id = r.id and c.content_id = r.content
      on conflict (page_id) do update set content_id = excluded.content_id, words = excluded.words, elements = excluded.elements`)
    after = rows.at(-1)!.id
  }
}

export function createSearch(context: Context) {
  const { db } = context
  return {
    /** Finds pages that contain every word. Each may be the beginning of a longer one. `ip` is where the search came from. */
    async find(actor: Actor | null, wikiId: string, input: { text: string; category?: string; page?: number; ip: string }): Promise<SearchResults> {
      const entry = await enter(db, actor, wikiId, 'view')
      await countAttempt(context, { key: `search:${actor?.accountId ?? networkOf(input.ip)}`, count: 60, period: MINUTE })
      const query = queryOf(input.text)
      if (query === null) return { results: [], total: 0, pages: 0 }
      const page = Number.isInteger(input.page) ? Math.max(1, Math.min(MOST_PAGES, input.page!)) : 1
      const matching = and(
        eq(pages.wikiId, wikiId), visiblePages(entry), input.category === undefined ? undefined : eq(pages.category, input.category),
        sql`${pageWords.words} @@ ${query}::text::tsquery`,
      )
      const isCurrent = and(eq(pageWords.pageId, pages.id), eq(pageWords.contentId, pages.contentId))
      const [[count], rows] = await Promise.all([
        db.select({ total: sql<number>`count(*)::int` }).from(pages).innerJoin(pageWords, isCurrent).leftJoin(categories, categoryOfPage).where(matching),
        db.select({ id: pages.id, category: pages.category, name: pages.name, contentId: pages.contentId }).from(pages).innerJoin(pageWords, isCurrent).leftJoin(categories, categoryOfPage).where(matching)
          .orderBy(sql`ts_rank('{0.1, 0.1, 0.4, 1}', ${pageWords.words}, ${query}::text::tsquery) desc`, pages.id).limit(PAGE_SIZE).offset((page - 1) * PAGE_SIZE),
      ])
      const contents = new Map((rows.length === 0 ? [] : await db.select().from(pageContents)
        .where(sql`${pageContents.id} in (select jsonb_array_elements_text(${JSON.stringify(rows.map((row) => row.contentId))}::text::jsonb)::uuid)`)).map((row) => [row.id, row as typeof row & Content]))
      const { total } = count!
      return {
        results: rows.flatMap(({ contentId, ...page }) => {
          const content = contents.get(contentId)
          // It was removed for good a moment ago.
          if (!content) return []
          return { page, title: markWords(content.title, input.text), excerpt: markWords(searchableText(content.document), input.text, EXCERPT), tags: content.tags }
        }),
        total, pages: Math.min(MOST_PAGES, Math.ceil(total / PAGE_SIZE)),
      }
    },

    /** Prepares pages that cannot be found yet, such as those from before there was a search. */
    fill: () => fillWords(context),
  }
}
