import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn, boolean, check, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core'

const id = () => uuid().primaryKey().defaultRandom()
const time = () => timestamp({ withTimezone: true })
const createdAt = () => time().notNull().defaultNow()

export const tokenKind = pgEnum('token_kind', ['verify', 'reset', 'change_email'])
export const joinPolicy = pgEnum('join_policy', ['automatic', 'request', 'invitation'])
export const wikiStatus = pgEnum('wiki_status', ['pending', 'active'])
export const memberRole = pgEnum('member_role', ['member', 'trusted', 'moderator', 'admin', 'owner'])

export const accounts = pgTable('accounts', {
  id: id(),
  username: text().notNull().unique(),
  email: text().notNull(),
  passwordHash: text().notNull(),
  emailVerifiedAt: time(),
  isOperator: boolean().notNull().default(false),
  createdAt: createdAt(),
}, (table) => [
  // An address belongs to an account only once it is confirmed. Until then several accounts may claim it.
  uniqueIndex('accounts_confirmed_email').on(table.email).where(sql`${table.emailVerifiedAt} is not null`),
  index().on(table.email),
  check('accounts_username_lowercase', sql`${table.username} = lower(${table.username})`),
  check('accounts_email_lowercase', sql`${table.email} = lower(${table.email})`),
])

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

export const wikis = pgTable('wikis', {
  id: id(),
  address: text().notNull().unique(),
  name: text().notNull(),
  description: text().notNull().default(''),
  lettering: text().notNull().default('sturdy'),
  joinPolicy: joinPolicy().notNull(),
  permissions: jsonb().$type<Record<string, string>>().notNull(),
  /** Goes up with every change of settings, so that two people cannot overwrite each other unnoticed. */
  settingsVersion: integer().notNull().default(1),
  status: wikiStatus().notNull(),
  frontPagePosition: integer(),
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
  wikiId: wikiId(),
  actorId: uuid().references(() => accounts.id, { onDelete: 'set null' }),
  action: text().notNull(),
  targetId: uuid().references(() => accounts.id, { onDelete: 'set null' }),
  details: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (table) => [index().on(table.wikiId, table.createdAt)])

export const revisionKind = pgEnum('revision_kind', ['create', 'edit', 'restore', 'rename', 'delete', 'undelete'])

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
  createdAt: createdAt(),
}, (table) => [
  uniqueIndex('revisions_number').on(table.pageId, table.number),
  index().on(table.wikiId, table.createdAt, table.id),
  index().on(table.contentId),
  index().on(table.authorId),
])

/** Former addresses that lead to a page. */
export const redirects = pgTable('redirects', {
  wikiId: wikiId(),
  category: text().notNull(),
  name: text().notNull(),
  pageId: pageId(),
}, (table) => [primaryKey({ columns: [table.wikiId, table.category, table.name] }), index().on(table.pageId)])

/** Categories with their own permissions. Any other category exists only as part of addresses. */
export const categories = pgTable('categories', {
  wikiId: wikiId(),
  name: text().notNull(),
  overrides: jsonb().$type<Record<string, string>>().notNull(),
}, (table) => [primaryKey({ columns: [table.wikiId, table.name] })])

export const rateLimits = pgTable('rate_limits', {
  key: text().primaryKey(),
  count: integer().notNull(),
  resetsAt: time().notNull(),
}, (table) => [index().on(table.resetsAt)])
