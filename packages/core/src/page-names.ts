import { invalid } from './problem.ts'

/** Where a page is found on its wiki. The category is empty for pages without one. */
export interface PageName {
  category: string
  name: string
}

const NAME_LENGTH = 100
const GROUP_LENGTH = 50
const MOST_TAGS = 30
const NOT_ALLOWED = /[^\p{L}\p{M}\p{N}]+/gu
const WORDS = /^[\p{L}\p{N}][\p{L}\p{M}\p{N}]*(?:-[\p{L}\p{N}][\p{L}\p{M}\p{N}]*)*$/u

/** Different spellings of the same text come out the same. Invisible joiners only change how letters look. */
const fold = (text: string) => text.normalize('NFKC').toLowerCase().replace(/[\u200c\u200d]/g, '').normalize('NFKC')

function readWords(text: string, length: number): string | null {
  const words = fold(text).replace(/[\s_\p{Pd}]+/gu, '-').replace(/^-|-$/g, '')
  return words.length <= length && WORDS.test(words) ? words : null
}

/** Reads the address of a page in any spelling. Returns null if it can never be one. */
export function parsePageName(path: string): PageName | null {
  const parts = path.normalize('NFKC').split(':')
  if (parts.length > 2) return null
  const name = readWords(parts.at(-1)!, NAME_LENGTH)
  const category = parts.length === 2 ? readWords(parts[0]!, GROUP_LENGTH) : ''
  return name === null || category === null ? null : { category, name }
}

export const formatPageName = ({ category, name }: PageName): string => (category ? `${category}:${name}` : name)

export function parseCategory(text: string): string | null {
  return readWords(text, GROUP_LENGTH)
}

/** Makes an address from a title. It has no category, even if the title contains a colon. */
export function suggestPageName(title: string, fallback = 'page'): string {
  const words = fold(title).replace(NOT_ALLOWED, '-').replace(/(^|-)\p{M}+/gu, '$1').replace(/-+/g, '-')
  const short = words.slice(0, NAME_LENGTH)
  return readWords(short.isWellFormed() ? short : short.slice(0, -1), NAME_LENGTH) ?? fallback
}

export function checkTags(value: string): string[] {
  const tags = new Set<string>()
  for (const text of value.split(',').map((text) => text.trim()).filter(Boolean)) {
    const tag = readWords(text, GROUP_LENGTH)
    if (!tag) {
      throw invalid('tags', fold(text).length > GROUP_LENGTH ? `A tag can have at most ${GROUP_LENGTH} characters.` : `"${text}" cannot be a tag. Use letters, digits and hyphens.`)
    }
    tags.add(tag)
  }
  if (tags.size > MOST_TAGS) throw invalid('tags', `A page can have at most ${MOST_TAGS} tags.`)
  return [...tags].sort()
}
