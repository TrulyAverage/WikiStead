import { randomBytes } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { schema } from '@wikistead/db'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { Actor, Core } from '../src/index.ts'
import { build, type Place } from './calls.ts'
import { appoint, cast, createWorld, PASSWORD, type World } from './setup.ts'

/** What someone can do who takes a wiki elsewhere, brings one here or ends one, in every role and state of a wiki. */
const { accounts, rateLimits, transfers, wikis } = schema
const STATES = {
  active: { status: 'active' }, pending: { status: 'pending' }, suspended: { status: 'suspended', suspendedAt: new Date(), suspendedReason: 'x' }, restoring: { status: 'restoring' },
  deleted: { status: 'deleted', deleteAt: new Date(Date.now() + 1e9), statusBefore: 'active' },
  removed: { status: 'deleted', deleteAt: new Date(Date.now() + 1e9), statusBefore: 'suspended', deletedReason: 'x' },
  refused: { status: 'active', exportRefusedAt: new Date(), exportRefusedReason: 'x' },
} as const
type State = keyof typeof STATES
const OPEN = { deleteAt: null, statusBefore: null, deletedReason: null, suspendedAt: null, suspendedReason: null, exportRefusedAt: null, exportRefusedReason: null }

type Ids = Place & { author: string; restore: string; archive: string }
type Who = 'visitor' | 'user' | 'member' | 'trusted' | 'moderator' | 'admin' | 'owner' | 'operator' | 'blocked' | 'suspended account'
type Rule = (who: Who, state: State) => string

const closed = (state: State) => ({ active: null, pending: null, refused: null, suspended: 'wiki-suspended', restoring: 'wiki-restoring', deleted: 'wiki-deleted', removed: 'wiki-deleted' })[state]
const signedIn = (rule: Rule): Rule => (who, state) => (who === 'visitor' ? 'signed-out' : who === 'suspended account' ? 'account-suspended' : rule(who, state))
/** For whoever owns the wiki, in every state but one. The others learn nothing about its state. */
const owners = (rule: (state: State) => string) => signedIn((who, state) => (who === 'owner' ? rule(state) : who === 'blocked' ? 'blocked' : 'not-allowed'))
/** For owners while the wiki is open. */
const ownersInside: Rule = signedIn((who, state) => closed(state) ?? (who === 'owner' ? 'ok' : state === 'pending' && (who === 'user' || who === 'operator') ? 'wiki-pending' : 'not-allowed'))
const operators = (rule: (state: State) => string = () => 'ok'): Rule => (who, state) => (who === 'visitor' ? 'signed-out' : who === 'operator' ? rule(state) : 'not-allowed')
/** These say nothing about the wiki. A suspended account is signed out, so it gets this far only with a request that was on its way. */
const everyone: Rule = (who) => (who === 'visitor' ? 'signed-out' : 'ok')

const CALLS: [string, Rule, (core: Core, actor: Actor | null, ids: Ids) => Promise<unknown>][] = [
  ['transfers.export', owners((state) => (state === 'restoring' ? 'wiki-restoring' : state === 'refused' ? 'export-refused' : 'ok')), (core, actor, { wikiId }) => core.transfers.export(actor, wikiId)],
  ['transfers.list', owners((state) => (state === 'restoring' ? 'wiki-restoring' : 'ok')), (core, actor, { wikiId }) => core.transfers.list(actor, wikiId)],
  ['transfers.mayRestore', everyone, (core, actor) => core.transfers.mayRestore(actor, { name: '', address: 'new' })],
  ['transfers.restore', (who, state) => (who === 'suspended account' ? 'signed-out' : everyone(who, state)), (core, actor, { archive }) => core.transfers.restore(actor, { name: '', address: 'new', archive })],
  ['transfers.find', (who) => (who === 'visitor' ? 'signed-out' : who === 'member' ? 'ok' : 'no-transfer'), (core, actor, { restore }) => core.transfers.find(actor, restore)],
  ['transfers.restores', everyone, (core, actor) => core.transfers.restores(actor)],
  ['wikis.mine', everyone, (core, actor) => core.wikis.mine(actor)],
  ['wikis.delete', (who, state) => (who === 'blocked' && !closed(state) ? 'blocked' : ownersInside(who, state)), (core, actor, { wikiId }) => core.wikis.delete(actor, wikiId, { address: 'skerry', password: PASSWORD })],
  ['wikis.keep', signedIn((who, state) => (state === 'removed' ? (who === 'operator' ? 'ok' : 'not-allowed') : who !== 'owner' ? 'not-allowed' : state === 'deleted' ? 'ok' : 'not-deleted')), (core, actor, { wikiId }) => core.wikis.keep(actor, wikiId)],
  ['people.forget', (who, state) => (who === 'operator' ? 'ok' : ownersInside(who, state)), (core, actor, { wikiId, author }) => core.people.forget(actor, wikiId, author)],
  ['people.former', ownersInside, (core, actor, { wikiId }) => core.people.former(actor, wikiId)],
  ['people.dismissFormer', ownersInside, (core, actor, { wikiId }) => core.people.dismissFormer(actor, wikiId)],
  ['operator.deleteWiki', operators((state) => (state === 'restoring' ? 'no-wiki' : 'ok')), (core, actor, { wikiId }) => core.operator.deleteWiki(actor, wikiId, { reason: 'x', now: false })],
  ['operator.refuseExport', operators(), (core, actor, { wikiId }) => core.operator.refuseExport(actor, wikiId, 'x')],
  ['operator.allowExport', operators(), (core, actor, { wikiId }) => core.operator.allowExport(actor, wikiId)],
]

let world: World
let place: Place
let people: Record<string, Actor | null>
let archive: string
beforeAll(async () => {
  archive = join(await mkdtemp(join(tmpdir(), 'wikistead-test-')), 'archive.zip')
  await writeFile(archive, 'x')
  world = await createWorld()
  const ana = await world.person('ana')
  place = await build(world, ana)
  people = { ...await cast(world, place.wikiId) }
  people.operator = { ...await world.person('chief'), operator: true }
  people.blocked = await appoint(world, place.wikiId, await world.person('blocked'), 'owner')
  await world.db.insert(schema.blocks).values({ wikiId: place.wikiId, accountId: people.blocked.accountId, reason: 'x', blockedBy: ana.accountId })
  people['suspended account'] = await appoint(world, place.wikiId, await world.person('banned'), 'owner')
  await world.core.operator.suspendAccount(people.operator, people['suspended account'].accountId, 'x')
})
afterAll(async () => {
  await world.close()
  await rm(dirname(archive), { recursive: true })
})

test.each(Object.keys(STATES) as State[])('on a wiki that is %s', async (state) => {
  const { db, core } = world
  for (const [name, expected, run] of CALLS) {
    for (const [who, actor] of Object.entries(people) as [Who, Actor | null][]) {
      await db.delete(transfers)
      await db.delete(wikis).where(eq(wikis.address, 'new'))
      await db.delete(rateLimits)
      await db.update(wikis).set({ ...OPEN, ...STATES[state] }).where(eq(wikis.id, place.wikiId))
      const [author] = await db.insert(accounts).values({
        username: `imported-${randomBytes(4).toString('hex')}`, email: '', passwordHash: '', importedInto: place.wikiId, importedName: 'Old', createdAt: new Date(), deletedAt: new Date(),
      }).returning()
      const [restore] = await db.insert(transfers).values({ kind: 'restore', accountId: people.member!.accountId, address: 'x', name: 'x', status: 'failed', createdAt: new Date() }).returning()
      const result = await run(core, actor, { ...place, author: author!.id, restore: restore!.id, archive }).then(() => 'ok', (error) => error.code ?? String(error))
      expect(result, `${name} as ${who}`).toBe(expected(who, state))
    }
  }
})
