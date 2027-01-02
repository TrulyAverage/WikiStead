import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn, bigint, boolean, check, customType, date, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core'

const id = () => uuid().primaryKey().defaultRandom()
const time = () => timestamp({ withTimezone: true })
const createdAt = () => time().notNull().defaultNow()
/** Words prepared for full-text search. */
const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' })

export const tokenKind = pgEnum('token_kind', ['verify', 'reset', 'change_email'])
export const joinPolicy = pgEnum('join_policy', ['automatic', 'request', 'invitation'])
export const wikiStatus = pgEnum('wiki_status', ['pending', 'active', 'suspended', 'restoring', 'deleted'])
export const memberRole = pgEnum('member_role', ['member', 'trusted', 'moderator', 'admin', 'owner'])

export const accounts = pgTable('accounts', {
  id: id(),
  username: text().notNull().unique(),
  /** Empty, like the password, once the account is deleted. */
  email: text().notNull(),
  passwordHash: text().notNull(),
  emailVerifiedAt: time(),
  isOperator: boolean().notNull().default(false),
  createdAt: createdAt(),
  /** The row stays, so that what the person wrote keeps one author. */
  deletedAt: time(),
  suspendedAt: time(),
  suspendedReason: text(),
  /**
   * For authors who came with a wiki from elsewhere. Nobody can sign in as one. They always count as deleted and have a
   * made-up username, so that nobody is mistaken for them.
   */
  importedInto: uuid().references((): AnyPgColumn => wikis.id, { onDelete: 'cascade' }),
  /** What they were called there. Null if that account was deleted, or if the name was removed since. */
  importedName: text(),
  importedRole: memberRole(),
}, (table) => [
  // An address belongs to an account only once it is confirmed. Until then several accounts may claim it.
  uniqueIndex('accounts_confirmed_email').on(table.email).where(sql`${table.emailVerifiedAt} is not null`),
  index().on(table.email),
  check('accounts_username_lowercase', sql`${table.username} = lower(${table.username})`),
  check('accounts_email_lowercase', sql`${table.email} = lower(${table.email})`),
  check('accounts_imported', sql`${table.importedInto} is null or (${table.deletedAt} is not null and ${table.email} = '' and ${table.passwordHash} = '' and ${table.emailVerifiedAt} is null and not ${table.isOperator})`),
  index().on(table.importedInto).where(sql`${table.importedInto} is not null`),
])

/** Names of deleted accounts, as hashes, so that nobody can take one and pass as that person. */
export const retiredUsernames = pgTable('retired_usernames', { hash: text().primaryKey() })

const accountId = () => uuid().notNull().references(() => accounts.id, { onDelete: 'cascade' })

/** Links sent by mail. Only a hash of each token is stored. */
export const accountTokens = pgTable('account_tokens', {
  id: id(),
  accountId: accountId(),
  kind: tokenKind().notNull(),
  hash: text().notNull().unique(),
  newEmail: text(),
  expiresAt: time().notNull(),
}, (table) => [index().on(table.accountId, table.kind), index().on(table.expiresAt)])

export const contentLicense = pgEnum('content_license', ['cc-by-sa-4.0', 'cc-by-4.0', 'cc0-1.0', 'all-rights-reserved'])

export const wikis = pgTable('wikis', {
  id: id(),
  address: text().notNull().unique(),
  name: text().notNull(),
  description: text().notNull().default(''),
  lettering: text().notNull().default('sturdy'),
  /** What others may do with text written from now on. */
  contentLicense: contentLicense().notNull().default('cc-by-sa-4.0'),
  joinPolicy: joinPolicy().notNull(),
  permissions: jsonb().$type<Record<string, string>>().notNull(),
  /** Goes up with every change of settings, so that two people cannot overwrite each other unnoticed. */
  settingsVersion: integer().notNull().default(1),
  status: wikiStatus().notNull(),
  suspendedAt: time(),
  suspendedReason: text(),
  /** How many approved edits someone needs before their work no longer waits. */
  approvals: integer().notNull().default(3),
  frontPagePosition: integer(),
  /** When a deleted wiki is removed for good, and what it was before. */
  deleteAt: time(),
  statusBefore: wikiStatus(),
  /** Set only if an operator deleted it. */
  deletedReason: text(),
  /** Set if an operator does not let the owners export it. */
  exportRefusedAt: time(),
  exportRefusedReason: text(),
  /** Set if an operator switched off the CSS that its themes have besides their settings. */
  cssOffAt: time(),
  cssOffReason: text(),
  /** When it came here from an archive. */
  restoredAt: time(),
  /** The theme of pages that have no other. Null stands for the look without a theme. */
  themeId: uuid().references((): AnyPgColumn => themes.id, { onDelete: 'set null' }),
  /** The links in the menu. Null stands for those every wiki starts with. */
  menu: jsonb().$type<unknown[]>(),
  menuVersion: integer().notNull().default(1),
  createdBy: uuid().references(() => accounts.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
}, (table) => [check('wikis_address_lowercase', sql`${table.address} = lower(${table.address})`)])

const wikiId = () => uuid().notNull().references(() => wikis.id, { onDelete: 'cascade' })

/** A session on the main domain has neither parent nor wiki. A wiki's session has both. */
export const sessions = pgTable('sessions', {
  id: id(),
  accountId: accountId(),
  parentId: uuid().references((): AnyPgColumn => sessions.id, { onDelete: 'cascade' }),
  wikiId: uuid().references(() => wikis.id, { onDelete: 'cascade' }),
  hash: text().notNull().unique(),
  createdAt: createdAt(),
  expiresAt: time().notNull(),
}, (table) => [index().on(table.accountId), index().on(table.parentId), index().on(table.expiresAt)])

/** Single-use codes that carry a sign-in from the main domain to a wiki. */
export const handoffs = pgTable('handoffs', {
  id: id(),
  sessionId: uuid().notNull().references(() => sessions.id, { onDelete: 'cascade' }),
  wikiId: wikiId(),
  codeHash: text().notNull().unique(),
  stateHash: text().notNull(),
  returnTo: text().notNull(),
  expiresAt: time().notNull(),
}, (table) => [index().on(table.sessionId), index().on(table.expiresAt)])

export const members = pgTable('members', {
  wikiId: wikiId(),
  accountId: accountId(),
  role: memberRole().notNull(),
  joinedAt: createdAt(),
}, (table) => [primaryKey({ columns: [table.wikiId, table.accountId] }), index().on(table.accountId)])

export const joinRequests = pgTable('join_requests', {
  wikiId: wikiId(),
  accountId: accountId(),
  message: text().notNull().default(''),
  createdAt: createdAt(),
}, (table) => [primaryKey({ columns: [table.wikiId, table.accountId] }), index().on(table.accountId)])

export const invitations = pgTable('invitations', {
  id: id(),
  wikiId: wikiId(),
  hash: text().notNull().unique(),
  email: text(),
  invitedBy: accountId(),
  expiresAt: time().notNull(),
  createdAt: createdAt(),
}, (table) => [index().on(table.wikiId), index().on(table.expiresAt)])

export const moderationLog = pgTable('moderation_log', {
  id: id(),
  /** Null for what concerns the installation as a whole. */
  wikiId: uuid().references(() => wikis.id, { onDelete: 'cascade' }),
  actorId: uuid().references(() => accounts.id, { onDelete: 'set null' }),
  action: text().notNull(),
  targetId: uuid().references(() => accounts.id, { onDelete: 'set null' }),
  details: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (table) => [
  index().on(table.wikiId, table.createdAt),
  // Deleting an account looks for everything that names it.
  index().on(table.actorId), index().on(table.targetId),
])

/** People who may not take part in a wiki for some time, or for good if there is no end. */
export const blocks = pgTable('blocks', {
  wikiId: wikiId(),
  accountId: accountId(),
  reason: text().notNull(),
  blockedBy: uuid().notNull().references(() => accounts.id),
  createdAt: createdAt(),
  expiresAt: time(),
}, (table) => [primaryKey({ columns: [table.wikiId, table.accountId] }), index().on(table.expiresAt)])

/** Each time a moderator took back everything someone did. */
export const reverts = pgTable('reverts', {
  id: id(),
  wikiId: wikiId(),
  targetId: uuid().notNull().references(() => accounts.id),
  actorId: uuid().notNull().references(() => accounts.id),
  /** Null means from the beginning. */
  since: time(),
  until: time().notNull(),
  createdAt: createdAt(),
  undoneAt: time(),
  undoneBy: uuid().references(() => accounts.id),
}, (table) => [index().on(table.wikiId, table.targetId)])

export const revisionKind = pgEnum('revision_kind', ['create', 'edit', 'restore', 'rename', 'delete', 'undelete', 'revert'])

export const pages = pgTable('pages', {
  id: id(),
  wikiId: wikiId(),
  /** Empty for pages without a category. */
  category: text().notNull(),
  name: text().notNull(),
  /** The current content. No foreign key, because each table would then need a row in the other one first. */
  contentId: uuid().notNull(),
  /** Number of the newest revision. */
  revision: integer().notNull(),
  overrides: jsonb().$type<Record<string, string>>().notNull().default({}),
  deletedAt: time(),
  createdAt: createdAt(),
  changedAt: createdAt(),
}, (table) => [
  uniqueIndex('pages_address').on(table.wikiId, table.category, table.name).where(sql`${table.deletedAt} is null`),
])

const pageId = () => uuid().notNull().references(() => pages.id, { onDelete: 'cascade' })

/** What a page said at some time. Revisions that do not change it, such as renames, share it with the one before. */
export const pageContents = pgTable('page_contents', {
  id: id(),
  pageId: pageId(),
  title: text().notNull(),
  tags: text().array().notNull(),
  document: jsonb().$type<{ version: number; children: unknown[] }>().notNull(),
  /** The theme chosen for the page. It may be gone by now, so this is no foreign key. */
  themeId: uuid(),
  /** The license of the wiki when this was written. */
  license: contentLicense().notNull(),
  /** Set when a moderator hid it. This covers title and tags as well. */
  hiddenAt: time(),
}, (table) => [index().on(table.pageId), index().using('gin', table.tags)])

export const revisions = pgTable('revisions', {
  id: id(),
  wikiId: wikiId(),
  pageId: pageId(),
  number: integer().notNull(),
  kind: revisionKind().notNull(),
  contentId: uuid().notNull().references(() => pageContents.id, { onDelete: 'cascade' }),
  /** The page's address from this revision on. */
  category: text().notNull(),
  name: text().notNull(),
  authorId: uuid().notNull().references(() => accounts.id),
  summary: text().notNull(),
  summaryHiddenAt: time(),
  restoredFrom: integer(),
  /** Whether the page is deleted from this revision on. */
  deleted: boolean().notNull().default(false),
  /** Set if this revision reverts someone's work or undoes that. */
  revertId: uuid().references(() => reverts.id),
  /** The moderator who let this through, if it had to wait. */
  approvedBy: uuid().references(() => accounts.id),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('revisions_number').on(table.pageId, table.number),
  index().on(table.wikiId, table.createdAt, table.id),
  index().on(table.contentId),
  index().on(table.authorId),
  index().on(table.approvedBy).where(sql`${table.approvedBy} is not null`),
  index().on(table.revertId).where(sql`${table.revertId} is not null`),
])

/** Former addresses that lead to a page. */
export const redirects = pgTable('redirects', {
  wikiId: wikiId(),
  category: text().notNull(),
  name: text().notNull(),
  pageId: pageId(),
}, (table) => [primaryKey({ columns: [table.wikiId, table.category, table.name] }), index().on(table.pageId)])

/** A look for the pages of a wiki. */
export const themes = pgTable('themes', {
  id: id(),
  wikiId: wikiId(),
  name: text().notNull(),
  /** Whether only people who manage the wiki can choose it for a page. */
  adminsOnly: boolean().notNull().default(false),
  /** The version in use. No foreign key, because each table would then need a row in the other one first. */
  versionId: uuid().notNull(),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('themes_name').on(table.wikiId, sql`lower(${table.name})`)])

export const themeVersions = pgTable('theme_versions', {
  id: id(),
  themeId: uuid().notNull().references(() => themes.id, { onDelete: 'cascade' }),
  number: integer().notNull(),
  /** Only what differs from the look without a theme. */
  values: jsonb().$type<Record<string, string | number | boolean>>().notNull(),
  /** As it was written. `compileCss` makes it safe each time it is used. */
  css: text().notNull().default(''),
  note: text().notNull().default(''),
  authorId: uuid().references(() => accounts.id),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('theme_versions_number').on(table.themeId, table.number), index().on(table.authorId)])

/** Changes to a theme that only the person who makes them can see. */
export const themeDrafts = pgTable('theme_drafts', {
  themeId: uuid().notNull().references(() => themes.id, { onDelete: 'cascade' }),
  accountId: uuid().notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  values: jsonb().$type<Record<string, string | number | boolean>>().notNull(),
  css: text().notNull().default(''),
  /** The version they started from. */
  baseId: uuid().notNull().references(() => themeVersions.id, { onDelete: 'cascade' }),
  /** Goes up each time it is saved. */
  saved: integer().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull(),
}, (table) => [primaryKey({ columns: [table.themeId, table.accountId] }), index().on(table.accountId), index().on(table.baseId)])

/** Elements that the people who manage a wiki made for its pages. */
export const elements = pgTable('elements', {
  id: id(),
  wikiId: wikiId(),
  /** What pages call it. */
  name: text().notNull(),
  /** The version in use. No foreign key, as for themes. */
  versionId: uuid().notNull(),
  /** A deleted element keeps its name until it is gone for good. */
  deletedAt: timestamp({ withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('elements_name').on(table.wikiId, table.name)])

/** Names that elements had before. Pages can still use them. */
export const elementNames = pgTable('element_names', {
  wikiId: wikiId(),
  name: text().notNull(),
  elementId: uuid().notNull().references(() => elements.id, { onDelete: 'cascade' }),
}, (table) => [primaryKey({ columns: [table.wikiId, table.name] }), index().on(table.elementId)])

export const elementVersions = pgTable('element_versions', {
  id: id(),
  elementId: uuid().notNull().references(() => elements.id, { onDelete: 'cascade' }),
  number: integer().notNull(),
  label: text().notNull(),
  about: text().notNull().default(''),
  fields: jsonb().notNull(),
  document: jsonb().notNull(),
  /** Whether people can write freely in it. */
  content: boolean().notNull(),
  /** Names of the elements in it. */
  uses: text().array().notNull().default(sql`'{}'`),
  /** As it was written. `compileCss` makes it safe each time it is used. */
  css: text().notNull().default(''),
  note: text().notNull().default(''),
  authorId: uuid().references(() => accounts.id),
  createdAt: createdAt(),
}, (table) => [uniqueIndex('element_versions_number').on(table.elementId, table.number), index().on(table.authorId)])

/** Changes to an element that only the person who makes them can see. They can have mistakes. */
export const elementDrafts = pgTable('element_drafts', {
  elementId: uuid().notNull().references(() => elements.id, { onDelete: 'cascade' }),
  accountId: uuid().notNull().references(() => accounts.id, { onDelete: 'cascade' }),
  label: text().notNull(),
  about: text().notNull(),
  fields: jsonb().notNull(),
  code: text().notNull(),
  css: text().notNull(),
  baseId: uuid().notNull().references(() => elementVersions.id, { onDelete: 'cascade' }),
  saved: integer().notNull(),
  updatedAt: timestamp({ withTimezone: true }).notNull(),
}, (table) => [primaryKey({ columns: [table.elementId, table.accountId] }), index().on(table.accountId), index().on(table.baseId)])

/** Categories with their own permissions or look. Any other category exists only as part of addresses. */
export const categories = pgTable('categories', {
  wikiId: wikiId(),
  name: text().notNull(),
  overrides: jsonb().$type<Record<string, string>>().notNull().default({}),
  themeId: uuid().references(() => themes.id, { onDelete: 'set null' }),
}, (table) => [primaryKey({ columns: [table.wikiId, table.name] })])

export const fileEventKind = pgEnum('file_event_kind', ['upload', 'replace', 'restore', 'delete', 'undelete', 'revert'])

export const files = pgTable('files', {
  id: id(),
  wikiId: wikiId(),
  /** The page an image was uploaded for, whose view limit it follows. Null for images of the wiki as a whole. */
  pageId: uuid().references(() => pages.id, { onDelete: 'cascade' }),
  name: text().notNull(),
  description: text().notNull(),
  /** Number of the newest version, which is the one shown. */
  version: integer().notNull(),
  deletedAt: time(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('files_name').on(table.wikiId, table.name).where(sql`${table.deletedAt} is null`),
  index().on(table.pageId),
])

/** What happened to a file. Restoring an old version adds a row that points to the same stored data. */
export const fileVersions = pgTable('file_versions', {
  id: id(),
  wikiId: wikiId(),
  fileId: uuid().notNull().references(() => files.id, { onDelete: 'cascade' }),
  number: integer().notNull(),
  kind: fileEventKind().notNull(),
  authorId: uuid().notNull().references(() => accounts.id),
  /** Where the data is stored. The copy for pages, if there is one, has the ending `-page`. */
  path: text().notNull(),
  /** The image in words, from this version on. */
  description: text().notNull().default(''),
  /** Whether the image is deleted from this version on. */
  deleted: boolean().notNull().default(false),
  revertId: uuid().references(() => reverts.id),
  approvedBy: uuid().references(() => accounts.id),
  type: text().notNull(),
  width: integer().notNull(),
  height: integer().notNull(),
  /** Size of the smaller copy for pages. Null if the image itself is small enough. */
  pageWidth: integer(),
  pageHeight: integer(),
  bytes: integer().notNull(),
  /** Space this row takes up. Zero if it shares the data of an earlier one. */
  storedBytes: integer().notNull(),
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('file_versions_number').on(table.fileId, table.number),
  index().on(table.wikiId, table.createdAt, table.id),
  index().on(table.path),
  index().on(table.authorId),
  index().on(table.approvedBy).where(sql`${table.approvedBy} is not null`),
  index().on(table.revertId).where(sql`${table.revertId} is not null`),
])

export const waitingKind = pgEnum('waiting_kind', ['create', 'edit', 'rename', 'upload', 'replace'])
export const waitingStatus = pgEnum('waiting_status', ['waiting', 'declined'])

/** An image that is stored but not on the wiki yet. */
export interface WaitingFile {
  description: string
  path: string
  type: string
  width: number
  height: number
  pageWidth: number | null
  pageHeight: number | null
  bytes: number
}

/** Work that waits for a moderator. It is kept apart from pages and images, so that no list can show it by mistake. */
export const waitingChanges = pgTable('waiting_changes', {
  id: id(),
  wikiId: wikiId(),
  authorId: uuid().notNull().references(() => accounts.id),
  kind: waitingKind().notNull(),
  status: waitingStatus().notNull().default('waiting'),
  /** Goes up whenever the author changes it, so that nobody approves what they have not seen. */
  version: integer().notNull().default(1),
  /** The page it changes, or the one an image is for. */
  pageId: uuid().references(() => pages.id, { onDelete: 'cascade' }),
  /** The revision an edit starts from. */
  base: integer(),
  /** The address a page gets. For images, `name` is the name of the image. */
  category: text().notNull().default(''),
  name: text().notNull().default(''),
  keepRedirect: boolean().notNull().default(true),
  content: jsonb().$type<{ title: string; tags: string[]; theme?: string | null; document: { version: number; children: unknown[] } }>(),
  license: contentLicense(),
  fileId: uuid().references(() => files.id, { onDelete: 'cascade' }),
  file: jsonb().$type<WaitingFile>(),
  storedBytes: integer().notNull().default(0),
  summary: text().notNull().default(''),
  reason: text(),
  decidedBy: uuid().references(() => accounts.id),
  decidedAt: time(),
  /** The revert that declined it, if one did. */
  revertId: uuid().references(() => reverts.id),
  createdAt: createdAt(),
  changedAt: createdAt(),
}, (table) => [
  uniqueIndex('waiting_page').on(table.authorId, table.pageId, table.kind).where(sql`${table.status} = 'waiting' and ${table.kind} in ('edit', 'rename')`),
  uniqueIndex('waiting_address').on(table.authorId, table.wikiId, table.category, table.name).where(sql`${table.status} = 'waiting' and ${table.kind} = 'create'`),
  uniqueIndex('waiting_image').on(table.authorId, table.wikiId, table.name).where(sql`${table.status} = 'waiting' and ${table.kind} in ('upload', 'replace')`),
  index().on(table.wikiId, table.status, table.changedAt, table.id),
  index().on(table.pageId),
  index().on(table.fileId),
])

export const revertResult = pgEnum('revert_result', ['reverted', 'left'])

/** What a revert did to one page, image or waiting change. */
export const revertItems = pgTable('revert_items', {
  id: id(),
  revertId: uuid().notNull().references(() => reverts.id, { onDelete: 'cascade' }),
  pageId: uuid().references(() => pages.id, { onDelete: 'cascade' }),
  fileId: uuid().references(() => files.id, { onDelete: 'cascade' }),
  changeId: uuid().references(() => waitingChanges.id, { onDelete: 'cascade' }),
  result: revertResult().notNull(),
  /** Why it was left for a person to look at. */
  reason: text(),
  /** What the person had done, in short. */
  what: text().notNull().default(''),
  /** The revision or version the revert added. */
  number: integer(),
  /** Addresses that led to the page because of what the person did. The revert took them away. */
  redirects: jsonb().$type<{ category: string; name: string }[]>(),
}, (table) => [index().on(table.revertId), index().on(table.pageId), index().on(table.fileId), index().on(table.changeId)])

export const reports = pgTable('reports', {
  id: id(),
  wikiId: wikiId(),
  /** Reports about the wiki itself go to the people who run the installation. */
  toOperator: boolean().notNull(),
  /** Null for people without an account. */
  reporterId: uuid().references(() => accounts.id),
  pageId: uuid().references(() => pages.id, { onDelete: 'cascade' }),
  fileId: uuid().references(() => files.id, { onDelete: 'cascade' }),
  personId: uuid().references(() => accounts.id),
  text: text().notNull(),
  createdAt: createdAt(),
  settledAt: time(),
  settledBy: uuid().references(() => accounts.id),
  note: text(),
}, (table) => [index().on(table.wikiId, table.toOperator, table.settledAt), index().on(table.pageId), index().on(table.fileId)])

/** What search looks through: the words of each page's current text. */
export const pageWords = pgTable('page_words', {
  pageId: uuid().primaryKey().references(() => pages.id, { onDelete: 'cascade' }),
  /** The text the words are from. If it is no longer the page's current one, they are out of date. */
  contentId: uuid().notNull(),
  words: tsvector().notNull(),
  /** Names of the wiki's own elements on the page. */
  elements: text().array().notNull().default(sql`'{}'`),
}, (table) => [index().using('gin', table.words)])

/** Where accounts were used from. Only operators see this, and each row is deleted after 90 days. */
export const accountAddresses = pgTable('account_addresses', {
  accountId: accountId(),
  address: text().notNull(),
  day: date({ mode: 'string' }).notNull(),
}, (table) => [primaryKey({ columns: [table.accountId, table.address, table.day] }), index().on(table.address), index().on(table.day)])

/** Stored data to delete. Data is listed here before it is written, so that a crash leaves nothing behind. */
export const fileRemovals = pgTable('file_removals', {
  path: text().primaryKey(),
  dueAt: time().notNull(),
}, (table) => [index().on(table.dueAt)])

export const transferKind = pgEnum('transfer_kind', ['export', 'restore'])
export const transferStatus = pgEnum('transfer_status', ['waiting', 'running', 'ready', 'failed'])

/** Exports and restores, which a worker does one after another. */
export const transfers = pgTable('transfers', {
  id: id(),
  kind: transferKind().notNull(),
  status: transferStatus().notNull().default('waiting'),
  /** Null once the wiki is gone. */
  wikiId: uuid().references(() => wikis.id, { onDelete: 'set null' }),
  /** What the wiki was called when someone asked for this. */
  address: text().notNull(),
  name: text().notNull(),
  /** Who asked for it. */
  accountId: uuid().references(() => accounts.id, { onDelete: 'set null' }),
  /** The archive, if it is stored. */
  path: text(),
  bytes: bigint({ mode: 'number' }),
  done: integer().notNull().default(0),
  total: integer().notNull().default(0),
  problem: jsonb().$type<{ code: string; message: string; details: Record<string, unknown> }>(),
  attempts: integer().notNull().default(0),
  /** When the worker last showed that it is still at it. */
  seenAt: time(),
  createdAt: createdAt(),
  finishedAt: time(),
  expiresAt: time(),
}, (table) => [
  uniqueIndex('transfers_one_at_a_time').on(table.wikiId).where(sql`${table.status} in ('waiting', 'running')`),
  index().on(table.status, table.createdAt),
  index().on(table.accountId),
])

/** Holds one row with secrets that belong to the installation as a whole. */
export const installation = pgTable('installation', {
  id: integer().primaryKey(),
  /** Signs the addresses of images that not everyone may see. */
  fileKey: text().notNull(),
})

export const rateLimits = pgTable('rate_limits', {
  key: text().primaryKey(),
  count: integer().notNull(),
  resetsAt: time().notNull(),
}, (table) => [index().on(table.resetsAt)])
