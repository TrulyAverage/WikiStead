import { checkHref } from './links.ts'
import { checkSetting, hasForbiddenCharacters } from './settings.ts'
import { type Field, type FieldKind, isText, type OwnElement, type PageDocument, type PageNode, type SettingValue } from './types.ts'
import type { DocumentProblem } from './validate.ts'

/** Elements that a wiki made itself. Their types start with this, so that no built-in element can get in their way. */
const PREFIX = 'own:'
const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/
const MOST_NAME = 40
export const OWN_LIMITS = { values: 60, valueLength: 2000 }

export const isFieldName = (name: string): boolean => name.length <= MOST_NAME && NAME.test(name)
/** Whether an own element can have this name. In code, `own-` in front says that the element is not the built-in one. */
export const isOwnName = (name: string) => name.length >= 2 && isFieldName(name) && !name.startsWith('own-')

const FIELD = /\[([a-z][a-z0-9]*(?:-[a-z0-9]+)*)\]/g

/** The names in brackets in a text of an own element. Only those of its fields mean something. */
export const fieldsIn = (text: string): string[] => Array.from(text.matchAll(FIELD), (match) => match[1]!)
export const replaceFields = (text: string, value: (name: string) => string | null): string => text.replace(FIELD, (found, name: string) => value(name) ?? found)
/** The name of the field, if the text is one in brackets and nothing else. */
export const fieldAlone = (text: unknown): string | null => (typeof text === 'string' && text.startsWith('[') && fieldsIn(text)[0]?.length === text.length - 2 ? fieldsIn(text)[0]! : null)

/** The name of an own element, or null for everything else. */
export function ownName(type: string): string | null {
  const name = type.startsWith(PREFIX) ? type.slice(PREFIX.length) : ''
  return isOwnName(name) ? name : null
}
export const typeOfOwn = (name: string): string => PREFIX + name

/** What people see of a type in a message. */
export const shownType = (type: string): string => (type.startsWith(PREFIX) ? type.slice(PREFIX.length) : type)

/** A readable name for an element that nothing is known about. */
export const labelOf = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1).replaceAll('-', ' ')

/** Finds values that could not be stored or written in code. What a field expects does not matter here. */
export function checkValues(label: string, settings: Record<string, unknown>): string | null {
  const entries = Object.entries(settings)
  if (entries.length > OWN_LIMITS.values) return `${label} has too many fields. There can be ${OWN_LIMITS.values}.`
  for (const [name, value] of entries) {
    if (!isFieldName(name)) return `${label} has no field called "${name.slice(0, 100)}". Names of fields have small letters, digits and hyphens.`
    if (typeof value !== 'string') return `The field "${name}" of ${label} must be text.`
    if (value.length > OWN_LIMITS.valueLength) return `The field "${name}" of ${label} can have at most ${OWN_LIMITS.valueLength} characters.`
    if (hasForbiddenCharacters(value)) return `The field "${name}" of ${label} must be a single line of text.`
  }
  return null
}

/** The address a value of a link field leads to. The name of a page is enough. Null if it leads nowhere. */
export function linkOf(value: string): string | null {
  if (value === '') return null
  if (checkHref(value) === null) return value
  const page = `/${value}`
  return checkHref(page) === null ? page : null
}

const NUMBER = /^-?\d{1,9}(\.\d{1,6})?$/

/** Returns what is wrong with a value, or null. An empty one is always fine. */
export function checkValue(field: Field, value: string): string | null {
  const { kind, label } = field
  if (value === '') return null
  switch (kind) {
    case 'text': return null
    case 'number': return NUMBER.test(value) ? null : `${label} must be a number.`
    case 'choice': return checkSetting({ kind, label, default: '', options: field.options ?? [] }, value)
    case 'toggle': return value === 'true' || value === 'false' ? null : `${label} must be true or false.`
    case 'link': return linkOf(value) === null ? `${label} must be the name of a page or an address, without spaces.` : null
    case 'image': case 'color': case 'length': return checkSetting({ kind, label, default: '' }, value)
  }
}

/** Turns the value of a field into the kind of value a setting expects. Null if it does not fit the field. */
export function readValue(field: Field, value: string): SettingValue | null {
  if (checkValue(field, value) !== null) return null
  if (field.kind === 'toggle') return value !== 'false'
  return field.kind === 'number' && value !== '' ? Number(value) : value
}

export const FIELD_KINDS: readonly FieldKind[] = ['text', 'number', 'choice', 'color', 'length', 'toggle', 'image', 'link']

/** Finds what is odd about the own elements on a page. None of it keeps the page from being saved. */
export function findHints(document: PageDocument, elements: OwnElement[]): DocumentProblem[] {
  const known = new Map(elements.map((element) => [element.name, element]))
  const hints: DocumentProblem[] = []
  const visit = (nodes: PageNode[], around: number[]) => nodes.forEach((node, index) => {
    if (isText(node)) return
    const path = [...around, index]
    const report = (message: string | null) => { if (message) hints.push({ path, message }) }
    const name = ownName(node.type)
    const element = name === null ? undefined : known.get(name)
    if (name !== null && !element) report(`This wiki has no element called "${name}".`)
    if (element) {
      const values = (node.settings ?? {}) as Record<string, string>
      for (const name of Object.keys(values)) if (!element.fields.some((field) => field.name === name)) report(`${element.label} has no field called "${name}".`)
      for (const field of element.fields) {
        const value = Object.hasOwn(values, field.name) ? values[field.name]! : field.start
        report(field.required && value.trim() === '' ? `${field.label} is not filled in.` : checkValue(field, value))
      }
      if (!element.content && node.children?.length) report(`${element.label} has no place for content, so what is inside is not shown.`)
    }
    visit(node.children ?? [], path)
  })
  visit(document.children, [])
  return hints
}
