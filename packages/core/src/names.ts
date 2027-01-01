import { domainToASCII } from 'node:url'
import { hasForbiddenCharacters } from '@wikistead/document'
import { invalid } from './problem.ts'

const RESERVED_USERNAMES = ['admin', 'administrator', 'deleted', 'moderator', 'operator', 'owner', 'root', 'support', 'system', 'wikistead']
const RESERVED_ADDRESSES = [
  'admin', 'api', 'app', 'assets', 'files', 'help', 'mail', 'smtp', 'static', 'status', 'support', 'wikistead', 'www',
]
const WORDS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export function checkUsername(value: string): string {
  const username = value.trim().toLowerCase()
  if (username.length < 3 || username.length > 30) throw invalid('username', 'Use 3 to 30 characters.')
  if (!WORDS.test(username)) {
    throw invalid('username', 'Use only the letters a to z, digits, and single hyphens between them.')
  }
  if (RESERVED_USERNAMES.includes(username) || /^(deleted|imported)-/.test(username)) throw invalid('username', 'This name is reserved. Choose another one.')
  return username
}

export function checkAddress(value: string): string {
  const address = value.trim().toLowerCase()
  if (address.length < 3 || address.length > 40) throw invalid('address', 'Use 3 to 40 characters.')
  if (!WORDS.test(address)) {
    throw invalid('address', 'Use only the letters a to z, digits, and single hyphens between them.')
  }
  if (RESERVED_ADDRESSES.includes(address)) throw invalid('address', 'This address is reserved. Choose another one.')
  return address
}

export function checkEmail(value: string): string {
  const [local = '', domain = '', ...rest] = value.trim().split('@')
  const asciiDomain = domainToASCII(domain).toLowerCase()
  const email = `${local.toLowerCase()}@${asciiDomain}`
  const valid = rest.length === 0 && email.length <= 254 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}$/.test(local.toLowerCase()) &&
    /^(?:[a-z0-9-]+\.)+[a-z0-9-]{2,}$/.test(asciiDomain)
  if (!valid) throw invalid('email', 'Enter an email address, such as ana@example.org.')
  return email
}

export function checkPassword(value: string, username: string, email: string): string {
  if (value.length < 10) throw invalid('password', 'Use at least 10 characters.')
  if (value.length > 200) throw invalid('password', 'Use at most 200 characters.')
  if ([username, email].includes(value.toLowerCase())) throw invalid('password', 'Use something other than your username or email address.')
  return value
}

/** Checks a line of text that is shown to others. */
export function checkLine(field: string, value: string, { min, max }: { min: number; max: number }): string {
  const text = value.trim().normalize('NFC')
  if (text.length < min) throw invalid(field, 'This is required.')
  if (text.length > max) throw invalid(field, `Use at most ${max} characters.`)
  if (/[\r\n]/.test(text) || hasForbiddenCharacters(text)) throw invalid(field, 'This contains characters that cannot be shown.')
  return text
}

/** Checks a longer text, in which line breaks are welcome. */
export function checkText(field: string, value: string, { min, max }: { min: number; max: number }): string {
  const text = value.replace(/\r\n?/g, '\n').normalize('NFC').trim()
  if (hasForbiddenCharacters(text.replace(/[\n\t]/g, ''))) throw invalid(field, 'This contains characters that cannot be shown.')
  const length = [...text].length
  if (length < min) throw invalid(field, 'Write something here first.')
  if (length > max) throw invalid(field, `Use at most ${max} characters.`)
  return text
}
