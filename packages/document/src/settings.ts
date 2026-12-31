import type { SettingDeclaration } from './types.ts'

export const PALETTE: readonly string[] = [
  'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray',
]

const FORBIDDEN_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\ufeff\p{Noncharacter_Code_Point}]/u
const ALL_FORBIDDEN_CHARACTERS = new RegExp(FORBIDDEN_CHARACTERS, 'gu')

/** Finds control characters, separators and broken emoji halves, which cannot be stored or displayed reliably. */
export function hasForbiddenCharacters(value: string): boolean {
  return FORBIDDEN_CHARACTERS.test(value) || !value.isWellFormed()
}

/** Removes the characters `hasForbiddenCharacters` finds. Line breaks and tabs stay. */
export function removeForbiddenCharacters(value: string): string {
  const clean = value.isWellFormed() ? value : value.replace(/\p{Surrogate}/gu, '')
  return clean.replace(ALL_FORBIDDEN_CHARACTERS, (character) => (character === '\n' || character === '\t' ? character : ''))
}

const LENGTH = /^(\d{1,4}(?:\.\d{1,3})?)(%|rem|px)$/
const LENGTH_MAXIMUM: Record<string, number> = { '%': 100, rem: 100, px: 2000 }
const IMAGE_NAME_LENGTH = 200

/** Returns what is wrong with a setting value, or null when it is valid. */
export function checkSetting(declaration: SettingDeclaration, value: unknown): string | null {
  const { label } = declaration
  switch (declaration.kind) {
    case 'text':
      if (typeof value !== 'string') return `${label} must be text.`
      if (declaration.required && value.trim() === '') return `${label} is required.`
      if (value.length > declaration.maxLength) {
        return `${label} can have at most ${declaration.maxLength} characters.`
      }
      if (hasForbiddenCharacters(value)) return `${label} must be a single line of text.`
      return null
    case 'number':
      if (!Number.isInteger(value) || Number(value) < declaration.min || Number(value) > declaration.max) {
        return `${label} must be a whole number from ${declaration.min} to ${declaration.max}.`
      }
      return null
    case 'choice':
      if (typeof value !== 'string' || !declaration.options.includes(value)) {
        return `${label} must be one of: ${declaration.options.join(', ')}.`
      }
      return null
    case 'color':
      if (value === '' || (typeof value === 'string' && (PALETTE.includes(value) || isHexColor(value)))) return null
      return `${label} must be one of ${PALETTE.join(', ')}, or a code such as #1a7f8e.`
    case 'length':
      if (value === '' || (typeof value === 'string' && isLength(value))) return null
      return `${label} must be a size such as 40%, 20rem or 300px.`
    case 'toggle':
      return typeof value === 'boolean' ? null : `${label} must be true or false.`
    case 'image':
      if (typeof value !== 'string') return `${label} must be a file name.`
      if (declaration.required && value.trim() === '') return `${label} is required.`
      if (value.length > IMAGE_NAME_LENGTH) return `${label} can have at most ${IMAGE_NAME_LENGTH} characters.`
      if (/[/\\]/.test(value) || hasForbiddenCharacters(value)) {
        return `${label} must be a file name without slashes.`
      }
      return null
  }
}

function isHexColor(value: string): boolean {
  return value.length === 7 && /^#[0-9a-f]{6}$/i.test(value)
}

function isLength(value: string): boolean {
  const match = LENGTH.exec(value)
  if (!match) return false
  const amount = Number(match[1])
  return amount >= 1 && amount <= LENGTH_MAXIMUM[match[2]!]!
}
