import { type Field, FIELD_KINDS, type FieldKind } from '@wikistead/document'
import { type ElementContent, type ElementPart, MOST_FIELDS, suggestElementName } from '@wikistead/elements'

/** How the form for an element sends what is in it. Fields are numbered, and each of their parts is an input. */
type Get = (name: string) => string

export const KINDS: Record<FieldKind, string> = {
  text: 'Text', number: 'Number', choice: 'Choice', color: 'Color', length: 'Size', toggle: 'Yes or no', image: 'Image', link: 'Link',
}
export const PARTS: Record<ElementPart, string> = { label: 'Name', about: 'Description', fields: 'Fields', code: 'Code', css: 'CSS' }

export const newField = (): Field => ({ name: '', label: '', kind: 'text', start: '', help: '', required: false })

/** Makes the name in code for a field, which no other field has. */
export const nameFor = (label: string, others: Field[]): string =>
  (label.trim() === '' ? '' : suggestElementName(label, (name) => name === 'content' || others.some((field) => field.name === name)))

export const optionsIn = (text: string): string[] => text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)

export function readElement(get: Get): ElementContent {
  const fields: Field[] = []
  for (let index = 0; index < Math.min(Number(get('fields')) || 0, MOST_FIELDS + 1); index++) {
    const part = (name: string) => get(`f${index}.${name}`)
    const kind = FIELD_KINDS.includes(part('kind') as FieldKind) ? part('kind') as FieldKind : 'text'
    const was = part('was')
    fields.push({
      name: part('name').trim() || nameFor(part('label'), fields), label: part('label'), kind, help: part('help'), required: part('required') === 'on',
      // Yes and no mean nothing to the other kinds.
      start: was !== kind && (was === 'toggle' || kind === 'toggle') ? '' : part('start'), ...(kind === 'choice' && { options: optionsIn(part('options')) }),
    })
  }
  return { label: get('label'), about: get('about'), fields, code: get('code'), css: get('css') }
}

/** Does what a button next to a field says. Returns the place of the field to look at next. */
export function changeFields(fields: Field[], what: string): { fields: Field[]; at: number | null } {
  const [action, text] = what.split(':')
  const at = Number(text)
  const next = [...fields]
  if (action === 'add' && next.length < MOST_FIELDS) return { fields: [...next, newField()], at: next.length }
  if (!next[at]) return { fields, at: null }
  if (action === 'remove') next.splice(at, 1)
  const to = action === 'up' ? at - 1 : action === 'down' ? at + 1 : at
  if (to !== at && next[to]) [next[at], next[to]] = [next[to]!, next[at]!]
  return { fields: next, at: action === 'remove' ? Math.min(at, next.length - 1) : Math.max(0, Math.min(to, next.length - 1)) }
}

/** What stands in a field until someone tries something else. */
export const sampleOf = ({ kind, label, start }: Field): string => start || (kind === 'text' ? label : kind === 'number' ? '3' : '')

/** The values to try an element with. `get` returns null for fields that nobody touched. */
export const readTried = (fields: Field[], get: (name: string) => string | null | undefined): Record<string, string> =>
  Object.fromEntries(fields.map((field) => [field.name, get(field.name) ?? sampleOf(field)]))

/** Servers refuse longer addresses. */
const LONGEST = 6000
/** Keeps what someone tries in the address, so that it is still there on the next screen. */
export function queryOf(fields: Field[], tried: Record<string, string>): string {
  const query = new URLSearchParams()
  for (const field of fields) {
    const value = tried[field.name]
    if (field.name === '' || value === undefined || value === sampleOf(field)) continue
    const before = query.toString()
    query.set(`v.${field.name}`, value.slice(0, 2000))
    if (query.toString().length > LONGEST) return before
  }
  return query.toString()
}
