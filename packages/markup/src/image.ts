import { coreRegistry } from '@wikistead/document'
import { serializeMarkup } from './serialize.ts'

/** The text that shows an image on a page. */
export const imageMarkup = (file: string, alt: string) =>
  serializeMarkup({ version: 1, children: [{ type: 'image', settings: { file, ...(alt ? { alt } : {}) } }] }, coreRegistry).trim()
