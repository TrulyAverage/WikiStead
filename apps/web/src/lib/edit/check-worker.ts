import { coreRegistry, type PageDocument, validateDocument } from '@wikistead/document'
import { checkMarkupSize, parseMarkup, type ParseResult } from '@wikistead/markup'
import type { Found } from './check.ts'

export type Question = { id: number } & ({ text: string; read?: boolean } | { document: PageDocument })
export type Answer = { id: number; problems: Found[]; result?: ParseResult }

self.onmessage = ({ data }: MessageEvent<Question>) => {
  const answer = (rest: Omit<Answer, 'id'>) => self.postMessage({ id: data.id, ...rest } satisfies Answer)
  if ('document' in data) {
    const result = validateDocument(data.document, coreRegistry)
    const tooLarge = result.ok ? checkMarkupSize(data.document, coreRegistry) : null
    return answer({ problems: result.ok ? (tooLarge ? [{ message: tooLarge }] : []) : result.problems.slice(0, 50) })
  }
  const result = parseMarkup(data.text, coreRegistry)
  answer({ problems: result.ok ? [] : result.problems.slice(0, 50), ...(data.read ? { result } : {}) })
}
// Loading takes time on a slow connection, which says nothing about the page.
self.postMessage('ready')
