import { coreRegistry, type PageDocument } from '@wikistead/document'
import { parseMarkup, serializeMarkup } from '@wikistead/markup'
import { createSchema } from '../src/index.ts'

export const schema = createSchema(coreRegistry)

export function page(markup: string): PageDocument {
  const result = parseMarkup(markup, coreRegistry)
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return result.document
}
export const markupOf = (document: PageDocument) => serializeMarkup(document, coreRegistry).trim()
