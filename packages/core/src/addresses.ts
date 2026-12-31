import { schema } from '@wikistead/db'
import { lt } from 'drizzle-orm'
import { type Context, DAY, later } from './context.ts'
import { networkOf } from './rate-limits.ts'

const { accountAddresses } = schema

/** How long addresses are kept, in days. */
const KEPT = 90

const dayOf = (date: Date) => date.toISOString().slice(0, 10)
/** What was noted today, so that not every request has to ask the database. */
const noted = new WeakMap<Context, { day: string; seen: Set<string> }>()

/** Notes where an account is used from, once a day. Only operators see this, to find accounts of the same person. */
export async function noteAddress(context: Context, accountId: string, ip: string): Promise<void> {
  const day = dayOf(context.now())
  const address = networkOf(ip)
  let today = noted.get(context)
  if (today?.day !== day || today.seen.size > 50_000) noted.set(context, today = { day, seen: new Set() })
  const key = `${accountId} ${address}`
  if (today.seen.has(key)) return
  await context.db.insert(accountAddresses).values({ accountId, address, day }).onConflictDoNothing()
  today.seen.add(key)
}

export async function forgetAddresses(context: Context): Promise<void> {
  await context.db.delete(accountAddresses).where(lt(accountAddresses.day, dayOf(later(context, -KEPT * DAY))))
}
