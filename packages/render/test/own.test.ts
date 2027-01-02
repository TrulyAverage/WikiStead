import type { ElementNode, PageNode } from '@wikistead/document'
import { shownRegistry } from '@wikistead/elements'
import { expect, test } from 'vitest'
import { renderDocument } from '../src/index.ts'

const html = (...children: ElementNode[]) => renderDocument({ version: 1, children }, { registry: shownRegistry, pageExists: () => true, resolveFile: () => null }).html
const text = (value: string): PageNode => ({ type: 'text', text: value })
const paragraph = (...children: PageNode[]): ElementNode => ({ type: 'paragraph', children })
const heading = (value: string): ElementNode => ({ type: 'heading', settings: { level: 2 }, children: [text(value)] })

test('an own element has a frame that its CSS can rely on', () => {
  expect(html({ type: 'own:character-card', children: [paragraph(text('Mara'))] })).toBe('<div class="ws-in-character-card"><div class="ws-own ws-own-character-card"><p>Mara</p></div></div>')
  expect(html({ type: 'own:star-line' })).toBe('<div class="ws-in-star-line"><div class="ws-own ws-own-star-line"></div></div>')
  expect(html({ type: 'own:star-line', settings: { former: 'line stars' } })).toContain('class="ws-own ws-own-star-line ws-own-line ws-own-stars"')
})

test('a notice says what is wrong and keeps what is inside', () => {
  expect(html({ type: 'notice', settings: { title: 'Gone <b>', text: 'This wiki has no element called "gone".' }, children: [paragraph(text('Hello'))] }))
    .toBe('<div class="ws-notice" role="note"><p class="ws-title">Gone &lt;b&gt;</p><p>This wiki has no element called &quot;gone&quot;.</p><p>Hello</p></div>')
})

test('headings and footnotes inside count with those of the page', () => {
  const card: ElementNode = { type: 'own:card', children: [heading('Bio'), paragraph(text('a'), { type: 'footnote', children: [text('inside')] })] }
  const result = html({ type: 'toc' }, paragraph(text('b'), { type: 'footnote', children: [text('before')] }), card, card)
  expect([...result.matchAll(/<h2 id="([^"]+)"/g)].map((match) => match[1])).toEqual(['s-bio', 's-bio-2'])
  expect([...result.matchAll(/<a href="#(s-[^"]+)"/g)].map((match) => match[1])).toEqual(['s-bio', 's-bio-2'])
  expect([...result.matchAll(/id="(n-\d)"/g)].map((match) => match[1])).toEqual(['n-1', 'n-2', 'n-3'])
})
