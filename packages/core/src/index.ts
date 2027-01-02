import { schema } from '@wikistead/db'
import { and, isNull, lte, sql } from 'drizzle-orm'
import { requireVerified } from './access.ts'
import { createAccounts, UNCONFIRMED_LIFETIME } from './accounts.ts'
import { createBlocks } from './blocks.ts'
import { type Actor, type Context, type CoreOptions, DAY, later } from './context.ts'
import { createFileAddresses } from './file-addresses.ts'
import { removeDiscarded } from './file-removal.ts'
import { removeDeletedWikis } from './removal.ts'
import { forgetTransfers } from './transfer-jobs.ts'
import { createTransfers, type Jobs, startThread } from './transfers.ts'
import { openStore } from './file-store.ts'
import { createFiles } from './files.ts'
import { createHeavy } from './heavy.ts'
import { createHistory } from './history.ts'
import { createMembers } from './members.ts'
import { createSearch, fillWords } from './search.ts'
import { createMenu } from './menu.ts'
import { createElements, forgetElements } from './elements.ts'
import { createThemes } from './themes.ts'
import { forgetAddresses } from './addresses.ts'
import { createOperator, frontPage } from './operator.ts'
import { createModeration } from './moderation.ts'
import { createLog } from './log.ts'
import { createReports } from './reports.ts'
import { createReverts } from './reverts.ts'
import { createPeople } from './people.ts'
import type { PageName } from './page-names.ts'
import { createPages } from './pages.ts'
import { describe } from './problem.ts'
import { countAttempt } from './rate-limits.ts'
import { createSessions } from './sessions.ts'
import { createWaiting, forgetDeclined } from './waiting.ts'
import { createWikis } from './wikis.ts'

export type { Block } from './access.ts'
export type { BlockedPerson, BlockInput } from './blocks.ts'
export type { Actor, CoreOptions, Mail } from './context.ts'
export type { Invitation, JoinRequest, Member } from './members.ts'
export { FRONT_PAGE_SIZE } from './operator.ts'
export { checkTags, formatPageName, type PageName, parseCategory, parsePageName, suggestPageName } from './page-names.ts'
export { type Found, type PageEntryInList, type PageInput, type PageRef, type PageView } from './pages.ts'
export * from './permissions.ts'
export { excerptOf, imageName, imagesOf, linksOf, pageOfLink } from './content.ts'
export { type FileStore, openStore, type StoreOptions } from './file-store.ts'
export { type FileEventKind, type FileVersion, type FileView } from './files.ts'
export type { Restore, Transfer } from './transfers.ts'
export type { LogEntry, LogFilter } from './log.ts'
export { LOG_ACTIONS, LOG_GROUPS, type LogAction, type LogGroup } from './log-actions.ts'
export type { ReportFilter, ReportGroup, ReportSubject } from './reports.ts'
export type { AccountCard, WikiCard } from './operator.ts'
export type { Profile } from './people.ts'
export type { LeftReason, RevertCounts, RevertItem, RevertPreview, RevertRange, RevertSummary, RevertView } from './reverts.ts'
export type { Change, ChangeFilter, FileChange, PageChange, RevisionView, WaitingItem } from './history.ts'
export { describe, Problem } from './problem.ts'
export type { Author, RevisionKind } from './revise.ts'
export { safePath, type NewSession, type Session } from './sessions.ts'
export type { SearchResult, SearchResults } from './search.ts'
export { removeLeftFolders, temporaryFolder } from './temporary.ts'
export type { Marked } from './words.ts'
export { checkMenu, type MenuEntry, type MenuLink, MOST_LINKS } from './menu.ts'
export type { LineChange } from './compare.ts'
export type { Look, ThemeChoice, ThemeEntry, ThemeOffer, ThemeSheet } from './themes.ts'
export { MOST_FILE_BYTES, type ThemeFile } from './theme-files.ts'
export { type ImageState, MOST_NOTE, type NewerTheme, type ThemeDraft, type ThemeEdit, type ThemeReview, type ThemeVersion } from './theme-drafts.ts'
export type { ElementEntry, KnownElement } from './elements.ts'
export { type ElementDraft, type ElementEdit, type ElementProblem, type ElementReview, type ElementVersionEntry, MOST_ELEMENT_CODE, MOST_ELEMENT_CSS, type NewerElement, type ShownElement } from './element-drafts.ts'
export type { Standing } from './standing.ts'
export type { OwnChange, PickedPart, Picks, Seen, WaitingChange, WaitingDetail, WaitingImage, WaitingPage } from './waiting.ts'
export type { Comparison, ComparisonRow, Content, MergePart, ThemeRef } from './versions.ts'
export { type Lettering, LETTERINGS, type License, LICENSES, type Deletion, type OwnWiki, type WikiRef, type WikiSettings, type WikiStatus, type WikiView } from './wikis.ts'

export type Core = ReturnType<typeof createCore>

/** Images have their own host, so that nothing in them can ever act for a wiki. Without subdomains they share the wiki's. */
export const filesUrl = ({ baseUrl, singleWiki }: Pick<CoreOptions, 'baseUrl' | 'singleWiki'>) =>
  new URL(singleWiki ? '/-/files/' : `${baseUrl.protocol}//files.${baseUrl.host}/`, baseUrl)

/** Everything WikiStead can do. Every function checks for itself whether the person acting may do it. */
export function createCore(options: CoreOptions) {
  const pending = new Set<Promise<unknown>>()
  const context: Context = {
    now: () => new Date(),
    ...options,
    files: openStore(options.files),
    filesUrl: filesUrl(options),
    background(work) {
      const tracked = work.catch((error) => console.error('Background work failed:', describe(error))).finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  }

  const saving = createHeavy({ workers: 2, timeout: 3000, queue: 20 })
  // Anyone may compare versions. With its own thread, that can never keep people from saving.
  const reading = createHeavy({ workers: 1, timeout: 3000, queue: 20 })

  const pages = createPages(context, saving)
  const addresses = createFileAddresses(context)
  const files = createFiles(context, addresses)
  const waiting = createWaiting(context, saving, reading, addresses)
  const history = createHistory(context, reading, waiting)
  const reverts = createReverts(context)
  const people = createPeople(context, history, reverts)
  const reports = createReports(context, people)

  const { announce, onWake, ...transfers } = createTransfers(context)
  let jobs: Jobs | null = null

  return {
    accounts: createAccounts(context),
    sessions: createSessions(context),
    wikis: createWikis(context),
    members: createMembers(context),
    blocks: createBlocks(context),
    pages,
    waiting,
    history,
    people,
    log: createLog(context),
    reports,
    moderation: createModeration(context),
    reverts,
    files,
    operator: createOperator(context, reports),
    transfers,
    search: createSearch(context),
    themes: createThemes(context, saving, reading),
    elements: createElements(context, saving, reading),
    menu: createMenu(context),
    frontPage: () => frontPage(context),

    /** Which pages exist and where images are, for the editor. What someone may not see is left out. */
    async lookUp(actor: Actor | null, wikiId: string, names: { pages: PageName[]; images: string[] }): Promise<{ pages: Set<string>; images: Awaited<ReturnType<typeof files.resolve>> }> {
      const { accountId } = requireVerified(actor)
      await countAttempt(context, { key: `look-up:${accountId}`, count: 120, period: 60_000 })
      const [found, images] = await Promise.all([pages.existing(actor, wikiId, names.pages), files.resolve(actor, wikiId, names.images)])
      return { pages: found, images }
    },

    /** Deletes what has expired. Call this every few minutes. */
    async cleanUp(): Promise<void> {
      const { accounts, accountTokens, blocks, handoffs, invitations, rateLimits, sessions } = schema
      const now = context.now()
      await context.db.delete(rateLimits).where(lte(rateLimits.resetsAt, now))
      await context.db.delete(accountTokens).where(lte(accountTokens.expiresAt, now))
      await context.db.delete(handoffs).where(lte(handoffs.expiresAt, now))
      await context.db.delete(invitations).where(lte(invitations.expiresAt, now))
      await context.db.delete(sessions).where(lte(sessions.expiresAt, now))
      await context.db.delete(accounts).where(and(isNull(accounts.emailVerifiedAt), isNull(accounts.deletedAt), lte(accounts.createdAt, later(context, -UNCONFIRMED_LIFETIME))))
      await context.db.delete(blocks).where(lte(blocks.expiresAt, later(context, -DAY)))
      await forgetElements(context)
      await forgetDeclined(context)
      await forgetAddresses(context)
      await removeDeletedWikis(context)
      await forgetTransfers(context)
      await removeDiscarded(context)
      await fillWords(context)
    },

    /** Whether the database answers. */
    async healthy(): Promise<boolean> {
      await context.db.execute(sql`select 1`)
      return true
    },

    /** Starts the thread for exports and restores. Without it, they wait until another server does them. */
    startJobs(databaseUrl: string): void {
      jobs ??= startThread(options, databaseUrl, (finished) => context.background(announce(finished)))
      onWake(jobs.wake)
    },

    /** Waits for work that continues after an answer was sent, such as some mails. */
    async settled(): Promise<void> {
      while (pending.size > 0) await Promise.all(pending)
    },

    /** Stops the threads for slow work. An export or restore goes back to the queue. */
    async close(): Promise<void> {
      await Promise.all([saving.close(), reading.close(), jobs?.close()])
    },
  }
}
