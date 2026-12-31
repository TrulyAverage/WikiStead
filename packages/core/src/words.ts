/** The longest word that is stored, in characters. Longer ones are cut, in searches as well. */
const LONGEST = 200
/** The database takes at most 1 MB for one page. */
const MOST_BYTES = 900_000
/** The database counts no further than this. */
const LAST_POSITION = 16_383
/** How often a word counts at most. More would only make searching slower. */
const MOST_PLACES = 20
const MOST_WORDS_IN_QUERY = 10
/** How far to look for a match that can be shown, in characters. Everyone waits while the server looks. */
const FARTHEST = 20_000

const segmenter = new Intl.Segmenter('en', { granularity: 'word' })

/** Brings a word into the form that is compared. Accents count only outside of Latin letters, where they matter more. */
function normalize(word: string): string {
  const plain = word.normalize('NFKC').replaceAll('’', "'").toLowerCase().normalize('NFD')
    .replace(/(\p{Script=Latin})[\u0300-\u036f]+/gu, '$1').normalize('NFC').replaceAll('\0', '')
  return plain.length > LONGEST ? plain.slice(0, LONGEST).toWellFormed().replace(/\ufffd$/, '') : plain
}

/** The words of a text with their places in it. Languages without spaces are split with a dictionary. */
function* tokensOf(text: string): Generator<{ word: string; start: number; end: number }> {
  for (const { segment, index, isWordLike } of segmenter.segment(text)) {
    if (!isWordLike) continue
    const word = normalize(segment)
    if (word) yield { word, start: index, end: index + segment.length }
  }
}

/** Written differently, a text can have other words: "m²" is one with a 2 in it. So it is brought into one form first. */
const plainTokens = (text: string) => tokensOf(text.normalize('NFKC'))

export const wordsOf = (text: string): string[] => Array.from(plainTokens(text), ({ word }) => word)

/** Quoted, nothing in a word can act as an operator. */
const quote = (word: string) => `'${word.toWellFormed().replace(/['\\]/g, '$&$&')}'`

/** Prepares a page for searching, in the form in which the database stores it. */
export function indexOf({ title, tags, text }: { title: string; tags: string[]; text: string }): string {
  const places = new Map<string, string[]>()
  let position = 0
  let bytes = 0
  for (const [part, weight] of [[title, 'A'], [tags.join(' '), 'B'], [text, 'D']] as const) {
    for (const { word } of plainTokens(part)) {
      position = Math.min(position + 1, LAST_POSITION)
      const found = places.get(word)
      if (found) {
        if (position < LAST_POSITION && found.length < MOST_PLACES) found.push(`${position}${weight}`)
        continue
      }
      bytes += Buffer.byteLength(word) + 2 * MOST_PLACES + 8
      if (bytes > MOST_BYTES) break
      places.set(word, [`${position}${weight}`])
    }
  }
  return Array.from(places, ([word, found]) => `${quote(word)}:${found.join(',')}`).join(' ')
}

const wanted = (text: string) => [...new Set(wordsOf(text.slice(0, 1000)))].slice(0, MOST_WORDS_IN_QUERY)

/** Turns what someone typed into a search for all of its words. Null if there is no word in it. */
export function queryOf(text: string): string | null {
  const words = wanted(text)
  return words.length === 0 ? null : words.map((word) => `${quote(word)}:*`).join(' & ')
}

export interface Marked {
  text: string
  match: boolean
}

/**
 * Splits a text into what matches a search and what does not. With `length`, only about as many characters are
 * returned, from around the first match.
 */
export function markWords(text: string, search: string, length?: number): Marked[] {
  const words = wanted(search)
  const matches = ({ word }: { word: string }) => words.some((start) => word.startsWith(start))
  let shown = text
  if (length !== undefined && text.length > length) {
    let first = 0
    for (const token of tokensOf(text.slice(0, FARTHEST))) {
      if (!matches(token)) continue
      first = token.start
      break
    }
    const start = Math.max(0, Math.min(first - Math.floor(length / 3), text.length - length))
    const end = Math.min(text.length, start + length)
    shown = text.slice(start, end)
    // Ends at spaces where there are any nearby, so that no word is cut.
    if (start > 0) shown = `…${shown.replace(/^\S{0,30}\s/, '').replace(/^[\udc00-\udfff]/, '')}`
    if (end < text.length) shown = `${shown.replace(/\s\S{0,30}$/, '').replace(/[\ud800-\udbff]$|[.,;:!?…\s]+$/, '')}…`
  }
  const parts: Marked[] = []
  let at = 0
  for (const token of tokensOf(shown)) {
    if (!matches(token)) continue
    if (token.start > at) parts.push({ text: shown.slice(at, token.start), match: false })
    parts.push({ text: shown.slice(token.start, token.end), match: true })
    at = token.end
  }
  if (at < shown.length) parts.push({ text: shown.slice(at), match: false })
  return parts
}
