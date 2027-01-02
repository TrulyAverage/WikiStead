import type { Field } from '@wikistead/document'
import { KINDS } from './form.ts'

const WORDS = { label: 'name', start: 'start value', help: 'help text' } as const

/** Says in words what is different in the fields of an element. */
export function fieldChanges(before: Field[], after: Field[]): string[] {
  const changes: string[] = []
  const kept = (fields: Field[], others: Field[]) => fields.filter(({ name }) => others.some((other) => other.name === name)).map(({ name }) => name)
  for (const field of after) {
    const old = before.find(({ name }) => name === field.name)
    if (!old) changes.push(`New field ${field.label}: ${KINDS[field.kind].toLowerCase()}${field.required ? ', must be filled in' : ''}`)
    else {
      for (const part of ['label', 'start', 'help'] as const) if (old[part] !== field[part]) changes.push(`${field.label}: ${WORDS[part]} ${old[part] ? `was “${old[part]}”, ` : ''}${field[part] ? `is now “${field[part]}”` : 'is now empty'}`)
      if (old.kind !== field.kind) changes.push(`${field.label}: ${KINDS[old.kind].toLowerCase()} becomes ${KINDS[field.kind].toLowerCase()}`)
      if (old.required !== field.required) changes.push(`${field.label} ${field.required ? 'must be filled in' : 'can be left empty'}`)
      if (field.options && old.options && field.options.join('\n') !== old.options.join('\n')) changes.push(`${field.label}: people choose from ${new Intl.ListFormat('en-GB', { type: 'disjunction' }).format(field.options)}`)
    }
  }
  for (const { name, label } of before) if (!after.some((field) => field.name === name)) changes.push(`${label} is gone`)
  if (kept(before, after).join() !== kept(after, before).join()) changes.push('The fields are in another order')
  return changes
}
