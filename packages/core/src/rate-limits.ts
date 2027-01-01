import { isIPv6 } from 'node:net'
import { schema } from '@wikistead/db'
import { eq, sql } from 'drizzle-orm'
import { type Context, later, type TransferContext } from './context.ts'
import { Problem } from './problem.ts'
import { hashToken } from './tokens.ts'

const { rateLimits } = schema

export interface Limit {
  key: string
  count: number
  /** How long after the first attempt the count starts again, in milliseconds. */
  period: number
}

/** Mails to one address count together, whatever they are for. The address itself is not kept. */
export const mailKey = (email: string) => `mail:${hashToken(email)}`

/** Counts an attempt before it is made, so that many at once cannot slip through. Throws when there were too many. */
export async function countAttempt(context: Context, { key, count, period }: Limit): Promise<void> {
  const now = context.now()
  const expired = sql`${rateLimits.resetsAt} <= ${now.toISOString()}`
  const [row] = await context.db.insert(rateLimits)
    .values({ key, count: 1, resetsAt: later(context, period) })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${rateLimits.count} + 1 end`,
        resetsAt: sql`case when ${expired} then excluded.resets_at else ${rateLimits.resetsAt} end`,
      },
    })
    .returning()
  if (row!.count <= count) return
  throw tooOften(row!.resetsAt, now)
}

/** Says how long to wait, rounded up, in the largest unit that fits more than once. */
function wait(milliseconds: number): string {
  const minutes = Math.max(1, Math.ceil(milliseconds / 60_000))
  if (minutes === 1) return 'a minute'
  if (minutes < 120) return `${minutes} minutes`
  const hours = Math.ceil(minutes / 60)
  return hours < 48 ? `${hours} hours` : `${Math.ceil(hours / 24)} days`
}

/** Throws if another attempt would be one too many, without counting it. */
export async function checkAttempts({ db, now }: Pick<Context, 'db' | 'now'>, { key, count }: Omit<Limit, 'period'>): Promise<void> {
  const [row] = await db.select().from(rateLimits).where(eq(rateLimits.key, key))
  if (row && row.count >= count && row.resetsAt > now()) throw tooOften(row.resetsAt, now())
}

const tooOften = (until: Date, now: Date) => new Problem('too-many-attempts', `That was tried too often. Try again in ${wait(until.getTime() - now.getTime())}.`)

/** Takes an attempt back that turned out not to count. */
export async function forgetAttempt(context: TransferContext, key: string): Promise<void> {
  await context.db.update(rateLimits).set({ count: sql`greatest(${rateLimits.count} - 1, 0)` }).where(eq(rateLimits.key, key))
}

/** Homes and servers usually have a whole IPv6 network, so its first half stands for one address. */
export function networkOf(ip: string): string {
  if (!isIPv6(ip)) return ip
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (mapped) return mapped[1]!
  const [start = '', end = ''] = ip.split('%')[0]!.split('::')
  const head = start ? start.split(':') : []
  const tail = end ? end.split(':') : []
  const groups = ip.includes('::') ? [...head, ...Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head
  return `${groups.slice(0, 4).map((group) => Number.parseInt(group, 16).toString(16)).join(':')}::/64`
}
