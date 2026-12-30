import { coreRegistry, type ElementNode, type PageNode, type Settings } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import * as fc from 'fast-check'
import { parseFragment, type DefaultTreeAdapterTypes as Dom } from 'parse5'
import { describe, expect, test } from 'vitest'
import { renderDocument, type RenderOptions } from '../src/index.ts'

const options: RenderOptions = {
  registry: coreRegistry,
  pageExists: (path) => path === '/here' || path === '/',
  resolveFile: (name) => (name === 'map.png' ? { url: '/files/map.png?a=1&b=2', width: 640, height: 480 } : null),
}
const render = (...children: ElementNode[]) => renderDocument({ version: 1, children }, options)
const html = (...children: ElementNode[]) => render(...children).html
const text = (value: string, ...marks: ('bold' | 'italic' | 'strike' | 'code')[]): PageNode =>
  marks.length ? { type: 'text', text: value, marks: marks.map((type) => ({ type })) } : { type: 'text', text: value }
const link = (value: string, href: string, ...marks: 'bold'[]): PageNode => ({
  type: 'text', text: value, marks: [{ type: 'link', href }, ...marks.map((type) => ({ type }))],
})
const paragraph = (...children: PageNode[]): ElementNode => ({ type: 'paragraph', children })
const heading = (value: string, level = 2): ElementNode => ({ type: 'heading', settings: { level }, children: [text(value)] })
const box = (settings: Settings = {}, ...children: ElementNode[]): ElementNode => ({ type: 'box', settings, children })

interface Tag { name: string; attributes: Record<string, string>; ancestors: string[] }

function tagsOf(source: string): Tag[] {
  const errors: string[] = []
  const fragment = parseFragment(source, { onParseError: (error) => errors.push(error.code) })
  expect(errors, source).toEqual([])
  const tags: Tag[] = []
  const visit = (node: Dom.ParentNode, ancestors: string[]) => {
    for (const child of node.childNodes) {
      if (!('tagName' in child)) continue
      const attributes = Object.fromEntries(child.attrs.map(({ name, value }) => [name, value]))
      tags.push({ name: child.tagName, attributes, ancestors })
      visit(child, [...ancestors, `${child.tagName}.${attributes.class ?? ''}`])
    }
  }
  visit(fragment, [])
  return tags
}

describe('text', () => {
  test('formatting', () => {
    expect(html(paragraph(text('a', 'bold', 'italic', 'strike', 'code'), { type: 'break' }, text('b'))))
      .toBe('<p><strong><em><s><code>a</code></s></em></strong><br>b</p>')
  })

  test('lists, quotes, code and dividers', () => {
    const item: ElementNode = { type: 'listItem', children: [paragraph(text('a'))] }
    expect(html({ type: 'list', children: [item] })).toBe('<ul><li><p>a</p></li></ul>')
    expect(html({ type: 'list', settings: { ordered: true, start: 3 }, children: [item] })).toBe('<ol start="3"><li><p>a</p></li></ol>')
    expect(html({ type: 'quote', children: [paragraph(text('a'))] })).toBe('<blockquote><p>a</p></blockquote>')
    expect(html({ type: 'code', settings: { language: 'js' }, children: [text('\na\n  b')] }))
      .toBe('<pre class="ws-code" data-language="js" tabindex="0"><code>\na\n  b</code></pre>')
    expect(html({ type: 'divider' })).toBe('<hr>')
  })

  test('everything written by authors is escaped', () => {
    const hostile = `<script>"'&`
    const output = html(
      paragraph(text(hostile), text(hostile, 'code')), heading(hostile), { type: 'code', settings: { language: hostile }, children: [text(hostile)] },
      box({ title: hostile }), { type: 'infobox', settings: { title: hostile } },
      { type: 'collapsible', settings: { title: hostile } }, { type: 'tabs', children: [{ type: 'tab', settings: { title: hostile } }] },
      { type: 'image', settings: { file: 'map.png', alt: hostile, caption: hostile } }, { type: 'image', settings: { file: '<script>.png' } },
      paragraph(link('x', '/"><script>')), { type: 'toc' },
    )
    expect(output).not.toContain('<script')
    expect(tagsOf(output).map((tag) => tag.name)).not.toContain('script')
    expect(tagsOf(output).find((tag) => tag.name === 'img')!.attributes.alt).toBe(hostile)
  })
})

describe('links', () => {
  test('existing, missing, external and mail links', () => {
    expect(html(paragraph(link('a', '/here')))).toBe('<p><a href="/here">a</a></p>')
    expect(html(paragraph(link('a', '/gone#x')))).toBe('<p><a class="ws-missing" href="/gone#s-x">a<span class="ws-hidden"> (page does not exist yet)</span></a></p>')
    expect(html(paragraph(link('a', 'https://a.example/?b&c')))).toBe('<p><a href="https://a.example/?b&amp;c" rel="nofollow ugc noopener">a</a></p>')
    expect(html(paragraph(link('a', 'mailto:a@b.example')))).toBe('<p><a href="mailto:a@b.example">a</a></p>')
  })

  test('section links match heading ids', () => {
    expect(html(paragraph(link('a', '#Überblick'), text(' '), link('b', '/here#First-Steps'))))
      .toBe('<p><a href="#s-überblick">a</a> <a href="/here#s-first-steps">b</a></p>')
  })

  test('section links copied from a browser work', () => {
    const hrefs = (...targets: string[]) =>
      tagsOf(html(heading('概要'), heading('Notes'), heading('S Pen'), paragraph(...targets.map((href) => link('x', href)))))
        .flatMap((tag) => tag.attributes.href ?? [])
    expect(hrefs('#%E6%A6%82%E8%A6%81')).toEqual(['#s-概要'])
    expect(hrefs('#s-%E6%A6%82%E8%A6%81')).toEqual(['#s-概要'])
    expect(hrefs('#s-notes')).toEqual(['#s-notes'])
    expect(hrefs('#s-pen')).toEqual(['#s-s-pen'])
    expect(hrefs('/here#s-notes')).toEqual(['/here#s-notes'])
    expect(hrefs('#50%')).toEqual(['#s-50'])
  })

  test('page addresses are decoded before looking them up', () => {
    const seen: string[] = []
    renderDocument({ version: 1, children: [paragraph(link('x', '/%E6%A6%82'), link('y', '/50%'))] }, { ...options, pageExists: (path) => seen.push(path) > 0 })
    expect(seen).toEqual(['/概', '/50%'])
  })

  test('a link with mixed formatting stays one link', () => {
    expect(html(paragraph(link('a ', '/here'), link('b', '/here', 'bold')))).toBe('<p><a href="/here">a <strong>b</strong></a></p>')
  })
})

describe('headings, contents and footnotes', () => {
  test('heading ids', () => {
    const output = html(heading('Überblick'), heading('概要', 3), heading('🎉'), heading('Notes'), heading('Notes'))
    expect(tagsOf(output).map((tag) => tag.attributes.id)).toEqual(['s-überblick', 's-概要', 's-section', 's-notes', 's-notes-2'])
  })

  test('the table of contents nests by level, respects its depth and may come first', () => {
    expect(html({ type: 'toc' }, heading('A'), box({}, heading('B', 3)), heading('C', 4), heading('D'))).toContain(
      '<nav class="ws-toc" aria-label="Contents"><ul><li><a href="#s-a">A</a><ul><li><a href="#s-b">B</a></li></ul></li><li><a href="#s-d">D</a></li></ul></nav>')
  })

  test('the table of contents copes with skipped levels', () => {
    expect(html({ type: 'toc', settings: { depth: 6 } }, heading('A', 4), heading('B', 2), heading('C', 5), heading('D', 3))).toContain(
      '<ul><li><a href="#s-a">A</a></li><li><a href="#s-b">B</a><ul><li><a href="#s-c">C</a></li><li><a href="#s-d">D</a></li></ul></li></ul>')
  })

  test('headings without readable text stay out of the contents', () => {
    expect(html({ type: 'toc' }, heading(' '), heading('A')).match(/<li>/g)).toHaveLength(1)
  })

  test('a table of contents without headings shows nothing', () => {
    expect(html({ type: 'toc' })).toBe('')
  })

  test('footnotes are numbered and link both ways', () => {
    const output = html(paragraph(text('a'), { type: 'footnote', children: [text('one', 'bold')] }), paragraph(text('b'), { type: 'footnote', children: [text('two')] }))
    expect(output).toContain('a<sup class="ws-note"><a id="r-1" href="#n-1">1</a></sup>')
    expect(output).toMatch(/<section class="ws-notes" aria-label="Footnotes"><ol><li id="n-1"><strong>one<\/strong> <a href="#r-1" aria-label="Back to text">[^<]+<\/a><\/li><li id="n-2">two/)
  })

  test('footnotes stay out of heading ids and contents', () => {
    const noted: ElementNode = { type: 'heading', children: [text('A'), { type: 'footnote', children: [text('secret')] }] }
    const output = html({ type: 'toc' }, noted)
    expect(output).toContain('<a href="#s-a">A</a>')
    expect(output.match(/secret/g)).toHaveLength(1)
  })
})

describe('elements', () => {
  test('style settings become classes, never style attributes', () => {
    const { html: output, css } = render(box({ title: 'T', color: 'teal', border: 'thick', spacing: 'large', align: 'center', phone: 'hide' }, paragraph(text('a'))))
    expect(output).toBe('<div class="ws-box ws-styled ws-tinted ws-color-teal ws-border-thick ws-spacing-large ws-align-center ws-phone-hide"><p class="ws-title">T</p><p>a</p></div>')
    expect(css).toBe('')
  })

  test('free values go into generated rules that are shared', () => {
    const { html: output, css } = render(box({ width: '40%', color: '#12ab9F' }), box({ width: '40%' }), box({ width: '20rem' }))
    expect(css).toBe('.ws-v1{--ws-accent:#12ab9f}\n.ws-v2{width:40%}\n.ws-v3{width:20rem}\n')
    expect(tagsOf(output).map((tag) => tag.attributes.class!.match(/ws-v\d/g))).toEqual([['ws-v1', 'ws-v2'], ['ws-v2'], ['ws-v3']])
  })

  test('info box, columns, tabs and collapsible', () => {
    const info = html({ type: 'infobox', settings: { title: 'T', image: 'map.png' }, children: [paragraph(text('a'))] })
    expect(info).toMatch(/^<aside class="ws-infobox ws-styled [^"]*ws-align-right[^"]*" aria-label="T"><p class="ws-title">T<\/p><img /)
    expect(html({ type: 'columns', children: [{ type: 'column', settings: { width: '30%' } }, { type: 'column' }] }))
      .toContain('<div class="ws-column ws-fixed ws-v1"></div><div class="ws-column"></div>')
    expect(html({ type: 'tabs', children: [{ type: 'tab', settings: { title: 'One' }, children: [paragraph(text('a'))] }] }))
      .toContain('<section class="ws-tab"><p class="ws-title">One</p><p>a</p></section>')
    expect(html({ type: 'collapsible', settings: { title: 'M', open: true }, children: [paragraph(text('a'))] }))
      .toMatch(/^<details class="ws-collapsible [^"]*" open><summary>M<\/summary><p>a<\/p><\/details>$/)
  })

  test('images carry their size, description and caption', () => {
    const output = html({ type: 'image', settings: { file: 'map.png', alt: 'A map', caption: 'The map' } })
    expect(output).toContain('<img src="/files/map.png?a=1&amp;b=2" width="640" height="480" alt="A map" loading="lazy"><figcaption>The map</figcaption>')
    expect(html({ type: 'gallery', children: [{ type: 'image', settings: { file: 'map.png' } }] })).toMatch(/^<div class="ws-gallery [^>]*><figure/)
  })

  test('an image without a width setting takes its own size', () => {
    const image = (settings: Settings = {}): ElementNode => ({ type: 'image', settings: { file: 'map.png', ...settings } })
    expect(render(image()).css).toBe('.ws-v1{width:640px}\n')
    expect(render(image()).html).toContain('ws-natural')
    expect(render(image({ width: '50%' })).css).toBe('.ws-v1{width:50%}\n')
    expect(render(image({ width: '50%' })).html).not.toContain('ws-natural')
  })

  test('a missing image says so', () => {
    expect(html({ type: 'image', settings: { file: 'gone.png' } })).toContain('<p class="ws-missing-file">Image not found: gone.png</p>')
    expect(html({ type: 'infobox', settings: { image: 'gone.png' } })).toContain('Image not found: gone.png')
  })

  test('tables have a header row and can scroll', () => {
    const row = (...values: string[]): ElementNode => ({
      type: 'tableRow', children: values.map((value, i) => ({ type: 'tableCell', settings: (i ? { align: 'right' } : {}) as Settings, children: [text(value)] })),
    })
    expect(html({ type: 'table', children: [row('a', 'b'), row('c', 'd')] })).toBe(
      '<div class="ws-table" tabindex="0" role="region" aria-label="Table"><table><thead><tr><th scope="col">a</th><th scope="col" class="ws-cell-right">b</th></tr></thead><tbody><tr><td>c</td><td class="ws-cell-right">d</td></tr></tbody></table></div>')
    expect(html({ type: 'table', children: [row('a')] })).not.toContain('<tbody>')
  })
})

test('random pages give safe, well-formed HTML with working links', async () => {
  await fc.assert(fc.property(arbitraryDocument(coreRegistry), (document) => {
    const output = renderDocument(document, options)
    const tags = tagsOf(output.html)
    const ids = tags.flatMap((tag) => tag.attributes.id ?? [])
    expect(new Set(ids).size).toBe(ids.length)
    for (const { name, attributes, ancestors } of tags) {
      expect(['script', 'style', 'iframe', 'object']).not.toContain(name)
      expect(Object.keys(attributes).filter((key) => key === 'style' || key.startsWith('on'))).toEqual([])
      if (attributes.href) expect(attributes.href).toMatch(/^(?:https?:\/\/|mailto:|\/(?!\/)|#)/i)
      const generated = ancestors.some((ancestor) => ancestor.includes('ws-toc') || ancestor.includes('ws-note'))
      if (generated && attributes.href?.match(/^#[nr]-\d+$/)) expect(ids).toContain(attributes.href.slice(1))
      if (ancestors.some((ancestor) => ancestor.includes('ws-toc')) && attributes.href) expect(ids).toContain(attributes.href.slice(1))
    }
    expect(output.css).toMatch(/^(?:\.ws-v\d+\{(?:width:[\d.]+(?:%|rem|px)|--ws-accent:#[0-9a-f]{6})\}\n)*$/)
  }), { numRuns: 1500 })
})
