import { type Queries, schema } from '@wikistead/db'
import { and, asc, count, eq, sql } from 'drizzle-orm'
import { confirmPassword } from './accounts.ts'
import { type Block, blocked, blockIsOn, type Entry, enter, findEntry, hasRequested, requireOpen, notAllowed, requireActor, requireVerified, signedOut, type WikiRow, writeLog } from './access.ts'
import { type Actor, type Context, DAY, later } from './context.ts'
import { type MenuEntry, menuOf } from './menu.ts'
import { checkAddress, checkLine } from './names.ts'
import { addStarterPages } from './pages.ts'
import { type Action, ACTIONS, can, checkPermissions, type JoinPolicy, type MemberRole, type Permissions, PRESETS, type Role } from './permissions.ts'
import { countAttempt, forgetAttempt, type Limit } from './rate-limits.ts'
import { DELETED_FOR } from './removal.ts'
import { isNew } from './revise.ts'
import { invalid, Problem } from './problem.ts'
import { type Standing, standingOf } from './standing.ts'
import { addFirstTheme, type Look, chooseLook } from './themes.ts'

const { accounts, blocks, members, wikis } = schema

/** Styles for a wiki's name, on the front page and in its own header. */
export const LETTERINGS = ['sturdy', 'narrow', 'wide', 'light', 'airy', 'bookish', 'slanted', 'typewriter'] as const
export type Lettering = typeof LETTERINGS[number]
/** What others may do with the text of a wiki. */
export const LICENSES = ['cc-by-sa-4.0', 'cc-by-4.0', 'cc0-1.0', 'all-rights-reserved'] as const
export const MOST_APPROVALS = 50
export type License = typeof LICENSES[number]
const JOIN_POLICIES: readonly JoinPolicy[] = ['automatic', 'request', 'invitation']

/** Any number works, as long as nothing else in the database uses it. */
const ONLY_WIKI_LOCK = 7_291_015

export type WikiStatus = WikiRow['status']

/** What is known about a wiki before checking who is asking. */
export interface WikiRef {
  id: string
  address: string
  status: WikiStatus
  license: License
}

/** What is to become of a deleted wiki. */
export interface Deletion {
  /** When it is removed for good. */
  until: Date
  /** Why an operator deleted it. Null if an owner did. */
  reason: string | null
}
export const deletionOf = ({ status, deleteAt, deletedReason }: Pick<WikiRow, 'status' | 'deleteAt' | 'deletedReason'>): Deletion | null =>
  status === 'deleted' && deleteAt ? { until: deleteAt, reason: deletedReason } : null

export interface OwnWiki {
  id: string
  address: string
  name: string
  role: MemberRole
  status: WikiStatus
  deleted: Deletion | null
}

export interface WikiView extends WikiRef {
  name: string
  description: string
  lettering: Lettering
  joinPolicy: JoinPolicy
  role: Role
  member: boolean
  /** Whether this person asked to join and waits for an answer. */
  requested: boolean
  /** Why this person may not take part, if they are blocked. */
  block: Block | null
  /** Null for people whose work never waits here. */
  standing: Standing | null
  /** What pages without a theme of their own look like. */
  look: Look
  menu: MenuEntry[]
  can: Record<Action, boolean>
}

export interface WikiSettings {
  name: string
  description: string
  lettering: Lettering
  license: License
  joinPolicy: JoinPolicy
  /** How many edits of a new member a moderator has to approve. Zero lets everything through. */
  approvals: number
  permissions: Permissions
  version: number
}

const refOf = ({ id, address, status, contentLicense }: Pick<WikiRow, 'id' | 'address' | 'status' | 'contentLicense'>): WikiRef =>
  ({ id, address, status, license: contentLicense })
const settingsOf = (wiki: WikiRow): WikiSettings => ({
  name: wiki.name, description: wiki.description, lettering: wiki.lettering as Lettering, license: wiki.contentLicense, joinPolicy: wiki.joinPolicy,
  approvals: wiki.approvals, permissions: wiki.permissions, version: wiki.settingsVersion,
})

function checkLicense(value: string): License {
  const license = LICENSES.find((license) => license === value)
  if (!license) throw invalid('license', 'Choose a license.')
  return license
}

/** Lets only owners of an open wiki go on. */
async function requireOwner(queries: Queries, actor: Actor | null, wikiId: string, options: { lock?: boolean } = {}): Promise<Entry> {
  requireActor(actor)
  const entry = await findEntry(queries, actor, wikiId, options)
  requireOpen(entry)
  if (entry.block) throw blocked(entry.block)
  if (entry.role !== 'owner') throw notAllowed('Only an owner can do this.')
  return entry
}

export const newWikis = (accountId: string) => `new-wikis:${accountId}`
export const newWikiLimit = async (context: Context, { accountId, operator }: Actor): Promise<Limit> => ({ key: newWikis(accountId), count: !operator && await isNew(context, accountId) ? 1 : 5, period: DAY })

export function requireCreator({ singleWiki }: Context, actor: Actor | null): Actor {
  const person = requireVerified(actor)
  if (singleWiki && !person.operator) throw notAllowed('Only an operator can create the wiki.')
  return person
}

/** Without subdomains the address is never seen, so nobody is asked for it. */
export const newAddress = ({ singleWiki }: Context, address: string) => (singleWiki ? 'main' : checkAddress(address))

const addressTaken = () => new Problem('address-taken', 'This address is taken. Choose another one.', { field: 'address' })

/** Throws if there is no room for another wiki by this person, or the address is taken. */
export async function requireRoom({ singleWiki, wikiLimit }: Context, queries: Queries, accountId: string, address: string): Promise<void> {
  if (singleWiki) {
    if ((await queries.select({ id: wikis.id }).from(wikis).limit(1)).length > 0) throw notAllowed('The wiki already exists.')
    return
  }
  const [owned] = await queries.select({ count: count() }).from(members).where(and(eq(members.accountId, accountId), eq(members.role, 'owner')))
  if (owned!.count >= wikiLimit) throw new Problem('wiki-limit', `You already own ${wikiLimit} wikis, which is the most one account may have here.`)
  if ((await queries.select({ id: wikis.id }).from(wikis).where(eq(wikis.address, address))).length > 0) throw addressTaken()
}

/** Adds a wiki that belongs to this person. */
export async function addWiki(context: Context, tx: Queries, { accountId }: Actor, values: Omit<typeof wikis.$inferInsert, 'createdBy' | 'createdAt'>): Promise<typeof wikis.$inferSelect> {
  // Locked, so that several requests at once cannot get past the limit, and so that the account stays.
  const [account] = await tx.select({ deletedAt: accounts.deletedAt, suspendedAt: accounts.suspendedAt }).from(accounts).where(eq(accounts.id, accountId)).for('no key update')
  if (!account || account.deletedAt || account.suspendedAt) throw signedOut()
  if (context.singleWiki) await tx.execute(sql`select pg_advisory_xact_lock(${ONLY_WIKI_LOCK})`)
  await requireRoom(context, tx, accountId, values.address)
  const [wiki] = await tx.insert(wikis).values({ ...values, createdBy: accountId, createdAt: context.now() }).onConflictDoNothing({ target: wikis.address }).returning()
  if (!wiki) throw addressTaken()
  await addFirstTheme(context, tx, wiki.id)
  await tx.insert(members).values({ wikiId: wiki.id, accountId, role: 'owner', joinedAt: context.now() })
  return wiki
}

export function createWikis(context: Context) {
  const { db } = context

  return {
    async create(actor: Actor | null, input: { name: string; address: string; preset: keyof typeof PRESETS; license?: string }): Promise<WikiRef> {
      const { accountId } = requireCreator(context, actor)
      const name = checkLine('name', input.name, { min: 1, max: 80 })
      const address = newAddress(context, input.address)
      if (!Object.hasOwn(PRESETS, input.preset)) throw invalid('preset', 'Choose who can take part.')
      const { joinPolicy, permissions } = PRESETS[input.preset]
      const contentLicense = checkLicense(input.license ?? LICENSES[0])

      await countAttempt(context, await newWikiLimit(context, actor!))
      return db.transaction(async (tx) => {
        const wiki = await addWiki(context, tx, actor!, { address, name, contentLicense, joinPolicy, permissions, status: context.approveWikis && !actor!.operator ? 'pending' : 'active' })
        await addStarterPages(context, tx, wiki.id, actor!)
        return refOf(wiki)
      }).catch(async (error) => {
        await forgetAttempt(context, newWikis(accountId))
        throw error
      })
    },

    async find(address: string): Promise<WikiRef | null> {
      const [wiki] = await db.select().from(wikis).where(eq(wikis.address, address))
      return wiki ? refOf(wiki) : null
    },

    /** The wiki of an installation in single-wiki mode, once it exists. */
    async only(): Promise<WikiRef | null> {
      const [wiki] = await db.select().from(wikis).orderBy(asc(wikis.createdAt)).limit(1)
      return wiki ? refOf(wiki) : null
    },

    /** What someone sees of a wiki and may do there. */
    async open(actor: Actor | null, wikiId: string): Promise<WikiView> {
      const { wiki, role, member, block } = await enter(db, actor, wikiId, 'view')
      const { name, description, lettering, joinPolicy } = settingsOf(wiki)
      return {
        ...refOf(wiki), name, description, lettering, joinPolicy, role, member, block,
        standing: actor ? await standingOf(db, wiki, role, actor.accountId) : null,
        look: (await chooseLook(db, { wiki, role }, { category: '', theme: null })).look,
        menu: menuOf(wiki),
        requested: !member && await hasRequested(db, wiki, actor),
        can: Object.fromEntries(ACTIONS.map((action) => [action, can(role, action, wiki.permissions)])) as Record<Action, boolean>,
      }
    },

    /** The wikis someone belongs to. Where their role may not read the wiki, its address stands in for its name. */
    async mine(actor: Actor | null): Promise<OwnWiki[]> {
      const rows = await db.select({
        id: wikis.id, address: wikis.address, name: wikis.name, role: members.role, status: wikis.status, permissions: wikis.permissions, blocked: blocks.reason,
        deleteAt: wikis.deleteAt, deletedReason: wikis.deletedReason,
      }).from(members)
        .innerJoin(wikis, eq(wikis.id, members.wikiId))
        .leftJoin(blocks, and(eq(blocks.wikiId, members.wikiId), eq(blocks.accountId, members.accountId), blockIsOn))
        .where(eq(members.accountId, requireActor(actor).accountId))
        .orderBy(asc(wikis.address))
      return rows
        .map(({ permissions, blocked, deleteAt, deletedReason, ...wiki }) => ({ ...wiki, deleted: deletionOf({ ...wiki, deleteAt, deletedReason }), name: can(blocked === null ? wiki.role : 'visitor', 'view', permissions as Permissions) && wiki.name ? wiki.name : wiki.address }))
        .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    },

    /**
     * Deletes a wiki. It closes at once and is removed for good a while later. The address and the password are asked for
     * again, because this takes away the work of everyone on it.
     */
    async delete(actor: Actor | null, wikiId: string, input: { address: string; password: string }): Promise<void> {
      const { wiki } = await requireOwner(db, actor, wikiId)
      if (input.address.trim().toLowerCase() !== wiki.address) throw invalid('address', 'This is not the address of this wiki.')
      await confirmPassword(context, actor!, input.password)
      await db.transaction(async (tx) => {
        const { wiki } = await requireOwner(tx, actor, wikiId, { lock: true })
        await tx.update(wikis).set({ status: 'deleted', statusBefore: wiki.status, deleteAt: later(context, DELETED_FOR), deletedReason: null }).where(eq(wikis.id, wikiId))
        for (const entry of [{ wikiId, details: {} }, { wikiId: null, details: { wiki: wiki.address, name: wiki.name } }]) {
          await writeLog(tx, { ...entry, actor, action: 'wiki-deleted', at: context.now() })
        }
      })
    },

    /** Takes back that a wiki was deleted. What an operator deleted, only an operator brings back. */
    async keep(actor: Actor | null, wikiId: string): Promise<void> {
      const person = requireActor(actor)
      await db.transaction(async (tx) => {
        const { wiki, role } = await findEntry(tx, person, wikiId, { lock: true })
        const byOperator = wiki.deletedReason !== null
        if (byOperator ? !person.operator : role !== 'owner') throw notAllowed(byOperator && role === 'owner' ? 'The people who run this website deleted this wiki, so only they can bring it back.' : undefined)
        if (wiki.status !== 'deleted' || wiki.deleteAt! <= context.now()) throw new Problem('not-deleted', 'This wiki is not deleted, or it is too late to bring it back.')
        const owners = await tx.select({ id: members.accountId }).from(members).where(and(eq(members.wikiId, wikiId), eq(members.role, 'owner'))).limit(1)
        if (owners.length === 0) throw new Problem('no-owner', 'This wiki has no owner any more, so nobody could look after it.')
        await tx.update(wikis).set({ status: wiki.statusBefore!, statusBefore: null, deleteAt: null, deletedReason: null }).where(eq(wikis.id, wikiId))
        for (const entry of [{ wikiId, details: byOperator ? { operator: true } : {} }, { wikiId: null, details: { wiki: wiki.address, name: wiki.name } }]) {
          await writeLog(tx, { ...entry, actor: person, action: 'wiki-kept', at: context.now() })
        }
      })
    },

    async settings(actor: Actor | null, wikiId: string): Promise<WikiSettings> {
      return settingsOf((await enter(db, actor, wikiId, 'manage')).wiki)
    },

    /** Saves settings. `version` is the one the form was opened with, so that nobody's change is overwritten unseen. */
    async updateSettings(actor: Actor | null, wikiId: string, input: {
      name: string; description: string; lettering: string; license: string; joinPolicy: string; approvals: number; permissions: unknown; version: number
    }): Promise<void> {
      await db.transaction(async (tx) => {
        const { wiki } = await enter(tx, actor, wikiId, 'manage', { lock: true })
        const before = settingsOf(wiki)
        if (input.version !== before.version) {
          throw new Problem('settings-changed', 'Someone else changed the settings in the meantime.', { details: { ...before } })
        }
        const lettering = LETTERINGS.find((lettering) => lettering === input.lettering)
        const joinPolicy = JOIN_POLICIES.find((policy) => policy === input.joinPolicy)
        if (!lettering) throw invalid('lettering', 'Choose one of the styles.')
        if (!joinPolicy) throw invalid('joinPolicy', 'Choose how people join.')
        if (!Number.isInteger(input.approvals) || input.approvals < 0 || input.approvals > MOST_APPROVALS) throw invalid('approvals', `Choose a number from 0 to ${MOST_APPROVALS}.`)
        const after = {
          name: checkLine('name', input.name, { min: 1, max: 80 }),
          description: checkLine('description', input.description, { min: 0, max: 300 }),
          lettering,
          license: checkLicense(input.license),
          joinPolicy,
          approvals: input.approvals,
          permissions: checkPermissions(input.permissions),
        }
        const { license: contentLicense, ...rest } = after
        await tx.update(wikis).set({ ...rest, contentLicense, settingsVersion: before.version + 1 }).where(eq(wikis.id, wikiId))

        const changes: Record<string, unknown> = {}
        for (const key of ['name', 'description', 'lettering', 'license', 'joinPolicy', 'approvals'] as const) {
          if (before[key] !== after[key]) changes[key] = [before[key], after[key]]
        }
        for (const action of ACTIONS) {
          if (before.permissions[action] !== after.permissions[action]) changes[action] = [before.permissions[action], after.permissions[action]]
        }
        if (Object.keys(changes).length > 0) {
          await writeLog(tx, { wikiId, actor: actor!, action: 'settings', details: changes, at: context.now() })
        }
      })
    },
  }
}
