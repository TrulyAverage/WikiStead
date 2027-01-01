import { LOG_ACTIONS } from '../log-actions.ts'
import { checkLine } from '../names.ts'
import { check, Flaw } from './flaws.ts'

export type Fields = Record<string, unknown>

/** Clocks of two servers can differ. */
const AHEAD = 60 * 60 * 1000
const LONGEST_DETAIL = 1000
const MOST_DETAILS = 50

/** Reads single values of an archive. Each function throws if the value cannot be what it has to be. */
export const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)

export function readFields(value: unknown, part?: string): Fields {
  if (!isFields(value)) throw new Flaw('This is not an object.', part)
  return value
}

/** Only what the object has itself, and never what every object has. */
export const get = (fields: Fields, name: string): unknown => (Object.hasOwn(fields, name) ? fields[name] : undefined)

export function readText(fields: Fields, name: string): string {
  const value = get(fields, name)
  if (typeof value !== 'string') throw new Flaw('This is not a text.', name)
  return value
}

export const readLine = (fields: Fields, name: string, size: { min: number; max: number }): string => check(name, () => checkLine(name, readText(fields, name), size))

export function readFlag(fields: Fields, name: string): boolean {
  const value = get(fields, name)
  if (typeof value !== 'boolean') throw new Flaw('This is neither true nor false.', name)
  return value
}

export function readCount(fields: Fields, name: string, most = 2 ** 31 - 1): number {
  const value = get(fields, name)
  if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > most) throw new Flaw('This is not a whole number from 1 up.', name)
  return Number(value)
}

export function readChoice<Choice extends string>(fields: Fields, name: string, choices: readonly Choice[]): Choice {
  const value = get(fields, name)
  const choice = choices.find((choice) => choice === value)
  if (choice === undefined) throw new Flaw(`This has to be one of ${choices.join(', ')}.`, name)
  return choice
}

export const orNull = <Value>(fields: Fields, name: string, read: (fields: Fields, name: string) => Value): Value | null => (get(fields, name) === null ? null : read(fields, name))

const isTime = (text: string) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(text) && !Number.isNaN(Date.parse(text)) && new Date(text).toISOString() === text

export function readTime(fields: Fields, name: string, now: Date): string {
  const text = readText(fields, name)
  if (!isTime(text) || text < '1970') throw new Flaw('This is not a time in the form 2027-01-31T09:30:00.000Z.', name)
  if (Date.parse(text) > now.getTime() + AHEAD) throw new Flaw('This time lies in the future.', name)
  return text
}

const WIKI_ACTIONS = Object.entries(LOG_ACTIONS).flatMap(([action, group]) => (group === 'operator' ? [] : [action as keyof typeof LOG_ACTIONS]))
export const readAction = (fields: Fields) => readChoice(fields, 'action', WIKI_ACTIONS)

const isSimple = (value: unknown) => value === null || typeof value === 'boolean' || typeof value === 'number' || (typeof value === 'string' && value.length <= LONGEST_DETAIL && value.isWellFormed() && !value.includes('\0'))

/** Details of an entry in the log. They are shown in sentences, so everything has to have the form these expect. */
export function readDetails(fields: Fields, action: string): Fields {
  const wrong = (key: string) => new Flaw(`"${key}" cannot be here in this form.`, 'details')
  const details = readFields(get(fields, 'details'), 'details')
  const entries = Object.entries(details)
  if (entries.length > MOST_DETAILS) throw new Flaw('There are too many of them.', 'details')
  for (const [key, value] of entries) {
    if (!/^[a-zA-Z]{1,40}$/.test(key) || ['operator', 'pageId', 'revertId', 'imported', 'constructor', 'toString', 'valueOf'].includes(key)) throw wrong(key)
    const isPair = Array.isArray(value) && value.length === 2 && value.every(isSimple)
    const isRights = (key === 'before' || key === 'after') && isFields(value) && Object.entries(value).every(([name, role]) => /^[a-z]{1,20}$/.test(name) && isSimple(role))
    if (action === 'settings' ? !isPair : !isSimple(value) && !isPair && !isRights) throw wrong(key)
    if (key === 'until' && value !== null && !(typeof value === 'string' && isTime(value))) throw wrong(key)
  }
  return details
}
