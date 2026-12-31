import { type Column, type SQL, sql } from 'drizzle-orm'

const CURSOR = /^(\d{1,13})_([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/

/** Marks a place in a list that is ordered by time. */
export const cursorOf = (at: Date, id: string) => `${at.getTime()}_${id}`

/** The condition that something is older than the last entry of the part before. */
export function olderThan(at: Column | SQL, id: Column | SQL, cursor: string | undefined): SQL | undefined {
  const [, time, last] = CURSOR.exec(cursor ?? '') ?? []
  return last ? sql`(date_trunc('milliseconds', ${at}), ${id}) < (${new Date(Number(time)).toISOString()}::timestamptz, ${last}::uuid)` : undefined
}
