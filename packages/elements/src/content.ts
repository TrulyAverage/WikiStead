import { type Field, FIELD_KINDS, type FieldKind, OWN_LIMITS } from '@wikistead/document'
import { MOST_FIELDS } from './fields.ts'

/** Everything about an own element that people write themselves. */
export interface ElementContent {
  label: string
  /** One line that helps people choose it. */
  about: string
  fields: Field[]
  code: string
  css: string
}

export const ELEMENT_PARTS = ['label', 'about', 'fields', 'code', 'css'] as const
export type ElementPart = typeof ELEMENT_PARTS[number]

const same = (first: unknown, second: unknown) => JSON.stringify(first) === JSON.stringify(second)
/** Fields with their keys in one order, which the database does not keep. */
const ordered = (content: ElementContent, part: ElementPart) => part === 'fields'
  ? content.fields.map(({ name, label, kind, start, help, required, options }) => [name, label, kind, start, help, required, options]) : content[part].trimEnd()

export const changedElementParts = (before: ElementContent, after: ElementContent): ElementPart[] =>
  ELEMENT_PARTS.filter((part) => !same(ordered(before, part), ordered(after, part)))

/** Joins what two people changed in the same version. Where both changed a part, it stays mine and is named in `conflicts`. */
export function mergeElementContent(base: ElementContent, mine: ElementContent, theirs: ElementContent): { content: ElementContent; changed: ElementPart[]; conflicts: ElementPart[] } {
  const changed = changedElementParts(base, theirs)
  const own = changedElementParts(base, mine)
  const conflicts = changed.filter((part) => own.includes(part) && changedElementParts(mine, theirs).includes(part))
  const taken = Object.fromEntries(changed.filter((part) => !own.includes(part)).map((part) => [part, theirs[part]]))
  const { label, about, fields, code, css } = { ...mine, ...taken }
  return { content: { label, about, fields, code, css }, changed, conflicts }
}

/** Brings fields that someone is still working on into their form. They can have mistakes, but not any size. */
export function looseFields(input: unknown): Field[] {
  const text = (value: unknown) => (typeof value === 'string' ? value.slice(0, OWN_LIMITS.valueLength + 1).toWellFormed().replaceAll('\0', '') : '')
  return (Array.isArray(input) ? input : []).slice(0, MOST_FIELDS + 1).filter((field) => typeof field === 'object' && field !== null).map((field) => {
    const kind = FIELD_KINDS.includes(field.kind) ? field.kind as FieldKind : 'text'
    return {
      name: text(field.name), label: text(field.label), kind, start: text(field.start), help: text(field.help), required: field.required === true,
      ...(kind === 'choice' ? { options: (Array.isArray(field.options) ? field.options : []).slice(0, 60).map(text) } : {}),
    }
  })
}

/** Makes a name for code out of the name that people see. */
export function suggestElementName(label: string, isTaken: (name: string) => boolean = () => false): string {
  const words = label.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '').replace(/[^a-z0-9]+/g, '-').replace(/^(own-|[-0-9]+)+/, '')
  const base = words.slice(0, 36).replace(/-+$/, '')
  const name = base.length < 2 ? 'element' : base
  if (!isTaken(name)) return name
  for (let number = 2; ; number++) if (!isTaken(`${name}-${number}`)) return `${name}-${number}`
}
