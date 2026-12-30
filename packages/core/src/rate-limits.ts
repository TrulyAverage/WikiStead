import { isIPv6 } from 'node:net'
import { schema } from '@wikistead/db'
import { eq, sql } from 'drizzle-orm'
import { type Context, later } from './context.ts'
import { Problem } from './problem.ts'

const { rateLimits } = schema

export interface Limit {
  key: string
  count: number
  /** How long after the first attempt the count starts again, in milliseconds. */
  period: number
}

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
  const minutes = Math.max(1, Math.ceil((row!.resetsAt.getTime() - now.getTime()) / 60_000))
  throw new Problem('too-many-attempts', `That was tried too often. Try again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`)
}

/** Takes an attempt back that turned out not to count. */
export async function forgetAttempt(context: Context, key: string): Promise<void> {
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
