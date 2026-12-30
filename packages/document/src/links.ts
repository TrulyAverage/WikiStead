import { hasForbiddenCharacters } from './settings.ts'

const MAXIMUM_LENGTH = 2000

/** Returns what is wrong with a link address, or null when it is allowed. */
export function checkHref(href: string): string | null {
  if (href.length > MAXIMUM_LENGTH) return `A link can have at most ${MAXIMUM_LENGTH} characters.`
  if (hasForbiddenCharacters(href) || /[\s\\]/.test(href)) {
    return 'A link cannot contain spaces, line breaks or backslashes.'
  }
  if (/^#./.test(href) || /^\/(?!\/)/.test(href) || /^mailto:./i.test(href)) return null
  if (/^https?:\/\/[^/]/i.test(href) && URL.canParse(href)) return null
  return 'A link must start with https://, http://, mailto:, / for a page, or # for a section.'
}
