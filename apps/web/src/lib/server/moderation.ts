import type { BlockInput, RevertRange } from '@wikistead/core'
import { Problem } from '@wikistead/core'
import type { Fields } from './forms.ts'

const HOUR = 3_600_000
const SPANS: Record<string, number> = { hour: HOUR, day: 24 * HOUR, week: 7 * 24 * HOUR }
const LENGTHS: Record<string, number> = { day: 24 * HOUR, week: 7 * 24 * HOUR, month: 30 * 24 * HOUR }

const at = (time: number) => new Date(Date.now() + time)

function readDate(text: string, field: string): Date {
  const date = new Date(`${text}T00:00:00Z`)
  if (!/^\d{4}-\d\d-\d\d$/.test(text) || Number.isNaN(date.getTime()) || text < '1970') throw new Problem('invalid', 'Choose a date.', { field })
  return date
}

/** Reads how long and why someone is to be blocked, from the fields in `BlockFields`. */
export function readBlock(field: Fields): BlockInput {
  const length = field('length')
  const until = length === 'permanent' ? null : length === 'date' ? readDate(field('until'), 'until') : LENGTHS[length] ? at(LENGTHS[length]) : undefined
  if (until === undefined) throw new Problem('invalid', 'Choose how long the block lasts.', { field: 'length' })
  return { reason: field('reason'), until }
}

export const RANGES = ['hour', 'day', 'week', 'all', 'dates'] as const
export type RangeName = typeof RANGES[number]

/** Reads the range of a revert from the address. The last day chosen counts as a whole. */
export function readRange(params: URLSearchParams): RevertRange & { name: RangeName; from: string; to: string } {
  const name = RANGES.find((name) => name === params.get('range')) ?? 'day'
  const [from, to] = [params.get('from') ?? '', params.get('to') ?? '']
  const chosen = { name, from, to }
  if (name === 'all') return { ...chosen, since: null, until: null }
  if (name !== 'dates') return { ...chosen, since: at(-SPANS[name]!), until: null }
  const end = to ? new Date(readDate(to, 'to').getTime() + 24 * HOUR - 1) : null
  return { ...chosen, since: from ? readDate(from, 'from') : null, until: end && end.getTime() < Date.now() ? end : null }
}

/** The beginning of a long list, and how long it is. */
export interface Shortened<Item> {
  first: Item[]
  total: number
}
export const shorten = <Item>(list: Item[]): Shortened<Item> => ({ first: list.slice(0, 100), total: list.length })
