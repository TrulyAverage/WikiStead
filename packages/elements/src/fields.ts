import { checkValue, type Field, FIELD_KINDS, type FieldKind, isFieldName, OWN_LIMITS } from '@wikistead/document'

export const MOST_FIELDS = 30
const MOST_OPTIONS = 50

export interface FieldProblem {
  /** The place of the field in the list. */
  field: number
  part: 'name' | 'label' | 'kind' | 'start' | 'help' | 'options'
  message: string
}

/** Names of kinds as they are used in messages. */
export const KIND_NAMES: Record<FieldKind, string> = {
  text: 'text', number: 'numbers', choice: 'a choice', color: 'colors', length: 'sizes', toggle: 'yes or no', image: 'images', link: 'links',
}

const isLine = (value: unknown, most: number): value is string => typeof value === 'string' && value.length <= most && value.isWellFormed() && !/[\p{Cc}\u2028\u2029]/u.test(value)

/** Checks the fields of an own element, and returns a clean copy of them. */
export function checkFields(input: unknown): { ok: true; fields: Field[] } | { ok: false; problems: FieldProblem[] } {
  const problems: FieldProblem[] = []
  const fields: Field[] = []
  for (const [index, given] of (Array.isArray(input) ? input : [null]).entries()) {
    const report = (part: FieldProblem['part'], message: string) => void problems.push({ field: index, part, message })
    if (index === MOST_FIELDS) {
      report('name', `An element can have ${MOST_FIELDS} fields.`)
      break
    }
    if (typeof given !== 'object' || given === null) {
      report('name', 'This is not a field.')
      continue
    }
    const { name, label, kind, start, help, required, options } = given as Record<string, unknown>
    const before = problems.length
    if (typeof name !== 'string' || !isFieldName(name)) report('name', 'The name in code has small letters a to z, digits and single hyphens, and starts with a letter.')
    else if (name === 'content') report('name', 'The name content is already used for the place where people write freely.')
    else if (fields.some((field) => field.name === name)) report('name', `Another field is already called ${name}.`)
    if (!isLine(label, 60) || label.trim() === '') report('label', 'Give the field a name of at most 60 characters.')
    if (!FIELD_KINDS.includes(kind as FieldKind)) report('kind', 'Choose what people fill in.')
    if (!isLine(help, 300)) report('help', 'The help text can have at most 300 characters.')
    if (kind === 'choice') {
      const fine = Array.isArray(options) && options.length > 0 && options.length <= MOST_OPTIONS && options.every((option) => isLine(option, 100) && option.trim() !== '') && new Set(options).size === options.length
      if (!fine) report('options', `A choice needs 1 to ${MOST_OPTIONS} different options of at most 100 characters.`)
    }
    if (!isLine(start, OWN_LIMITS.valueLength)) report('start', `The start value can have at most ${OWN_LIMITS.valueLength} characters.`)
    if (problems.length > before) continue
    const field: Field = {
      name: name as string, label: (label as string).trim(), kind: kind as FieldKind, start: kind === 'toggle' && start === '' ? 'false' : start as string,
      help: (help as string).trim(), required: required === true, ...(kind === 'choice' ? { options: options as string[] } : {}),
    }
    const wrong = checkValue({ ...field, label: 'The start value' }, field.start)
    if (wrong) report('start', wrong)
    fields.push(field)
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, fields }
}
