import { findHints, type PageDocument, validateDocument } from '@wikistead/document'
import { checkMarkupSize, parseMarkup, type ParseResult } from '@wikistead/markup'
import type { Found } from './check.ts'
import { type Own, registryOf } from './own-elements.ts'
import { lineOf } from './positions.ts'

export type Question = { id: number; own: Own } & ({ text: string; read?: boolean } | { document: PageDocument })
export type Answer = { id: number; problems: Found[]; hints: Found[]; result?: ParseResult }

const MOST = 50

self.onmessage = ({ data }: MessageEvent<Question>) => {
  const answer = (rest: Omit<Answer, 'id'>) => self.postMessage({ id: data.id, ...rest } satisfies Answer)
  const registry = registryOf(data.own)
  const hintsOn = (document: PageDocument) => findHints(document, [...data.own.elements, ...data.own.former]).slice(0, MOST)
  if ('document' in data) {
    const result = validateDocument(data.document, registry)
    const tooLarge = result.ok ? checkMarkupSize(data.document, registry) : null
    return answer({ problems: result.ok ? (tooLarge ? [{ message: tooLarge }] : []) : result.problems.slice(0, MOST), hints: result.ok ? hintsOn(data.document) : [] })
  }
  const result = parseMarkup(data.text, registry)
  const hints = result.ok ? hintsOn(result.document).map(({ path, message }) => ({ line: lineOf(result.positions, path) ?? 1, message })) : []
  answer({ problems: result.ok ? [] : result.problems.slice(0, MOST), hints, ...(data.read ? { result } : {}) })
}
// Loading takes time on a slow connection, which says nothing about the page.
self.postMessage('ready')
