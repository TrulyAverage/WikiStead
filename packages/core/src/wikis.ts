import { schema } from '@wikistead/db'
import { and, asc, count, eq, sql } from 'drizzle-orm'
import { type Block, blockIsOn, enter, hasRequested, notAllowed, requireActor, requireVerified, signedOut, type WikiRow, writeLog } from './access.ts'
import { type Actor, type Context, DAY } from './context.ts'
import { checkAddress, checkLine } from './names.ts'
import { addStarterPages } from './pages.ts'
import { type Action, ACTIONS, can, checkPermissions, type JoinPolicy, type MemberRole, type Permissions, PRESETS, type Role } from './permissions.ts'
import { countAttempt, forgetAttempt } from './rate-limits.ts'
import { isNew } from './revise.ts'
import { invalid, Problem } from './problem.ts'
import { type Standing, standingOf } from './standing.ts'

const { accounts, blocks, members, wikis } = schema

/** Styles for a wiki's name, on the front page and in its own header. */
export const LETTERINGS = ['sturdy', 'narrow', 'wide', 'light', 'airy', 'bookish', 'slanted', 'typewriter'] as const
export type Lettering = typeof LETTERINGS[number]
/** What others may do with the text of a wiki. */
export const LICENSES = ['cc-by-sa-4.0', 'cc-by-4.0', 'cc0-1.0', 'all-rights-reserved'] as const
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

export function createWikis(context: Context) {
  const { db } = context

  return {
    async create(actor: Actor | null, input: { name: string; address: string; preset: keyof typeof PRESETS; license?: string }): Promise<WikiRef> {
      const { accountId, operator } = requireVerified(actor)
      if (context.singleWiki && !operator) throw notAllowed('Only an operator can create the wiki.')
      const name = checkLine('name', input.name, { min: 1, max: 80 })
      // Without subdomains the address is never seen, so nobody is asked for it.
      const address = context.singleWiki ? 'main' : checkAddress(input.address)
      if (!Object.hasOwn(PRESETS, input.preset)) throw invalid('preset', 'Choose who can take part.')
      const { joinPolicy, permissions } = PRESETS[input.preset]
      const contentLicense = checkLicense(input.license ?? LICENSES[0])

      const limit = `new-wikis:${accountId}`
      await countAttempt(context, { key: limit, count: await isNew(context, accountId) ? 1 : 5, period: DAY })
      return db.transaction(async (tx) => {
        // Locked, so that several requests at once cannot get past the limit, and so that the account stays.
        const [account] = await tx.select({ deletedAt: accounts.deletedAt, suspendedAt: accounts.suspendedAt }).from(accounts).where(eq(accounts.id, accountId)).for('no key update')
        if (!account || account.deletedAt || account.suspendedAt) throw signedOut()
        if (context.singleWiki) {
          await tx.execute(sql`select pg_advisory_xact_lock(${ONLY_WIKI_LOCK})`)
          if ((await tx.select({ id: wikis.id }).from(wikis).limit(1)).length > 0) throw notAllowed('The wiki already exists.')
        } else {
          const [owned] = await tx.select({ count: count() }).from(members)
            .where(and(eq(members.accountId, accountId), eq(members.role, 'owner')))
          if (owned!.count >= context.wikiLimit) {
            throw new Problem('wiki-limit', `You already own ${context.wikiLimit} wikis, which is the most one account may have here.`)
          }
        }
        const [wiki] = await tx.insert(wikis).values({
          address, name, contentLicense, joinPolicy, permissions, status: context.approveWikis && !operator ? 'pending' : 'active',
          createdBy: accountId, createdAt: context.now(),
        }).onConflictDoNothing({ target: wikis.address }).returning()
        if (!wiki) throw new Problem('address-taken', 'This address is taken. Choose another one.', { field: 'address' })
        await tx.insert(members).values({ wikiId: wiki.id, accountId, role: 'owner', joinedAt: context.now() })
        await addStarterPages(context, tx, wiki.id, actor!)
        return refOf(wiki)
      }).catch(async (error) => {
        await forgetAttempt(context, limit)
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
        requested: !member && await hasRequested(db, wiki, actor),
        can: Object.fromEntries(ACTIONS.map((action) => [action, can(role, action, wiki.permissions)])) as Record<Action, boolean>,
      }
    },

    /** The wikis someone belongs to. Where their role may not read the wiki, its address stands in for its name. */
    async mine(actor: Actor | null): Promise<{ address: string; name: string; role: MemberRole; status: WikiRef['status'] }[]> {
      const rows = await db.select({
        address: wikis.address, name: wikis.name, role: members.role, status: wikis.status, permissions: wikis.permissions, blocked: blocks.reason,
      }).from(members)
        .innerJoin(wikis, eq(wikis.id, members.wikiId))
        .leftJoin(blocks, and(eq(blocks.wikiId, members.wikiId), eq(blocks.accountId, members.accountId), blockIsOn))
        .where(eq(members.accountId, requireActor(actor).accountId))
        .orderBy(asc(wikis.address))
      return rows
        .map(({ permissions, blocked, ...wiki }) => ({ ...wiki, name: can(blocked === null ? wiki.role : 'visitor', 'view', permissions as Permissions) ? wiki.name : wiki.address }))
        .sort((a, b) => a.name.localeCompare(b.name, 'en'))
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
        if (!Number.isInteger(input.approvals) || input.approvals < 0 || input.approvals > 50) throw invalid('approvals', 'Choose a number from 0 to 50.')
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
