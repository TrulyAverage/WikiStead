import type { ShownElement } from '@wikistead/core'
import type { PageDocument } from '@wikistead/document'
import { ELEMENT_STARTERS, fillElements, parseTemplate, shownRegistry } from '@wikistead/elements'
import { renderDocument } from '@wikistead/render'
import { compileCss } from '@wikistead/theme'
import { fontFaces } from '@wikistead/theme/font-files'
import type { RequestEvent } from '@sveltejs/kit'
import { readTried } from '#lib/element/form.ts'
import { setApart } from './editing.ts'
import { type Rendered, render } from './pages.ts'

/** An element as the screens for admins show it. `own` is its CSS. */
export type Preview = Rendered & { own: string }

const CONTENT: PageDocument['children'] = [
  { type: 'paragraph', children: [{ type: 'text', text: 'What someone writes inside the element stands here. It can have ' }, { type: 'text', text: 'bold words', marks: [{ type: 'bold' }] }, { type: 'text', text: ', lists and boxes.' }] },
]
/** A page with nothing but the element on it. */
const pageWith = (name: string, content: boolean, values: Record<string, string>): PageDocument =>
  ({ version: 1, children: [{ type: `own:${name}`, settings: values, ...(content && { children: CONTENT }) }] })

/** The values to try that an address has. */
export const triedIn = (url: URL) => (name: string): string | null => url.searchParams.get(`v.${name}`)

/** Shows an element with the values that someone tries. Several on one screen need different numbers. */
export async function preview(event: RequestEvent, wikiId: string, { template, css }: ShownElement, tried: (name: string) => string | null | undefined, number = 0): Promise<Preview> {
  const { html, css: own, sheets } = await render(event, wikiId, pageWith(template.name, template.content, readTried(template.fields, tried)), { own: template })
  return { ...setApart({ html, css: own }, number), sheets, own: css }
}

/** All that a screen needs when it shows more than one. */
export const together = (shown: Preview[]) => ({ css: shown.map(({ css }) => css).join(''), own: shown.map(({ own }) => own).join(''), sheets: [...new Set(shown.flatMap(({ sheets }) => sheets))] })

const SAMPLES: Record<string, Record<string, string>> = {
  card: { name: 'Mara Lind', 'first-seen': 'The lighthouse' }, profile: { name: 'Ada', role: 'Writes about ships', since: '2024' }, chapters: { previous: 'chapter-1', contents: 'chapters', next: 'chapter-3' },
}

/** The examples to start from, each with a picture of it. They are the same everywhere. */
export const starters = (() => {
  const shown = Object.entries(ELEMENT_STARTERS).map(([id, { label, about, fields, code, css }], index) => {
    const result = parseTemplate(code, fields, { elements: [], kept: [] })
    if (!result.ok) throw new Error(`The example ${id} has a mistake.`)
    const name = `example-${id}`
    const document = fillElements(pageWith(name, result.content, { ...readTried(fields, () => null), ...SAMPLES[id] }), () => ({ name, label, about, fields, content: result.content, document: result.document }))
    const { css: sheet, fonts } = compileCss(css, { within: `ws-in-${name}` })
    return { id, label, about, ...setApart(renderDocument(document, { registry: shownRegistry, pageExists: () => true, resolveFile: () => null }), index), sheets: [], own: fonts.map(fontFaces).join('') + sheet }
  })
  return { ...together(shown), list: shown.map(({ id, label, about, html }) => ({ id, label, about, html: html.replace(/ id="[^"]*"/g, '') })) }
})()
