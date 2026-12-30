import { coreRegistry, type PageNode } from '@wikistead/document'
import { describe, expect, test } from 'vitest'
import { parseMarkup } from '../src/index.ts'

const lines = (...parts: string[]) => parts.join('\n')

function tree(source: string) {
  const result = parseMarkup(source, coreRegistry)
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return result.document.children
}

function problems(source: string) {
  const result = parseMarkup(source, coreRegistry)
  return result.ok ? [] : result.problems.map(({ line, message }) => [line, message])
}

const text = (value: string, ...marks: string[]): PageNode =>
  (marks.length ? { type: 'text', text: value, marks: marks.map((type) => ({ type })) } : { type: 'text', text: value }) as PageNode
const paragraph = (...children: PageNode[]) => ({ type: 'paragraph', children })

describe('Markdown', () => {
  test('text formatting, links and breaks', () => {
    expect(tree('a **b** *c* ~~d~~ `e` [f **g**](/h)\\\ni')).toEqual([
      paragraph(
        text('a '), text('b', 'bold'), text(' '), text('c', 'italic'), text(' '), text('d', 'strike'), text(' '), text('e', 'code'), text(' '),
        { type: 'text', text: 'f ', marks: [{ type: 'link', href: '/h' }] },
        { type: 'text', text: 'g', marks: [{ type: 'link', href: '/h' }, { type: 'bold' }] },
        { type: 'break' }, text('i'),
      ),
    ])
  })

  test('a single line break in the source is a space', () => {
    expect(tree('a\nb')).toEqual([paragraph(text('a b'))])
  })

  test('headings', () => {
    expect(tree('## A\n\n### B')).toEqual([
      { type: 'heading', children: [text('A')] },
      { type: 'heading', settings: { level: 3 }, children: [text('B')] },
    ])
  })

  test('lists, with nesting and a first number', () => {
    expect(tree('3. a\n   - b')).toEqual([{
      type: 'list', settings: { ordered: true, start: 3 },
      children: [{
        type: 'listItem',
        children: [paragraph(text('a')), { type: 'list', children: [{ type: 'listItem', children: [paragraph(text('b'))] }] }],
      }],
    }])
  })

  test('quotes, dividers and fenced code', () => {
    expect(tree('> a\n\n---\n\n```js\n<b>\n:::\n```')).toEqual([
      { type: 'quote', children: [paragraph(text('a'))] },
      { type: 'divider' },
      { type: 'code', settings: { language: 'js' }, children: [text('<b>\n:::')] },
    ])
  })

  test('indented text is a paragraph, not code', () => {
    expect(tree('    a')).toEqual([paragraph(text('a'))])
  })

  test('tables', () => {
    const cell = (value: string, align?: string) => ({ type: 'tableCell', ...(align && { settings: { align } }), children: [text(value)] })
    expect(tree('| a | b |\n| - | -: |\n| c | d |')).toEqual([{
      type: 'table',
      children: [
        { type: 'tableRow', children: [cell('a'), cell('b', 'right')] },
        { type: 'tableRow', children: [cell('c'), cell('d', 'right')] },
      ],
    }])
  })

  test('text right above a divider stays text', () => {
    expect(tree('Some text\n---\nmore')).toEqual([paragraph(text('Some text')), { type: 'divider' }, paragraph(text('more'))])
    expect(tree('Total\n-')).toEqual([paragraph(text('Total -'))])
    expect(tree('Total\n===')).toEqual([paragraph(text('Total ==='))])
  })

  test('code may hold long runs of markers', () => {
    for (const line of ['>'.repeat(50), ':'.repeat(50), `${'+ '.repeat(50)}a`, '> ```', '      - a']) {
      expect(tree(`\`\`\`\n${line}\n${line}\n\`\`\``), line).toEqual([{ type: 'code', children: [text(`${line}\n${line}`)] }])
    }
  })

  test('fenced code closes inside quotes and lists', () => {
    expect(tree('> ```\n> a\n> ```\n\n- ~~~~\n  b\n  ~~~~')).toHaveLength(2)
  })

  test('an image on its own line', () => {
    expect(tree('![A map](map.png)')).toEqual([{ type: 'image', settings: { file: 'map.png', alt: 'A map' } }])
  })

  test('bare web addresses stay text', () => {
    expect(tree('see https://a.example now')).toEqual([paragraph(text('see https://a.example now'))])
  })

  test('Windows line endings give the same page', () => {
    const source = '## A\n\n:::box{title="T"}\na\nb\n:::\n\n```\nx\ny\n```\n'
    expect(tree(source.replaceAll('\n', '\r\n'))).toEqual(tree(source))
  })
})

describe('elements', () => {
  test('the info box from the design', () => {
    const source = lines(':::infobox{color="teal" border="thick" width="40%" phone="stack"}', '**Founded:** 2026', ':::')
    expect(tree(source)).toEqual([{
      type: 'infobox', settings: { color: 'teal', border: 'thick', width: '40%' },
      children: [paragraph(text('Founded:', 'bold'), text(' 2026'))],
    }])
  })

  test('nested boxes use a longer outer fence', () => {
    expect(tree(lines('::::box', ':::box{title="In"}', 'a', ':::', '', 'b', '::::'))).toEqual([
      { type: 'box', children: [{ type: 'box', settings: { title: 'In' }, children: [paragraph(text('a'))] }, paragraph(text('b'))] },
    ])
  })

  test('columns, tabs, gallery, collapsible and table of contents', () => {
    expect(tree(lines('::::columns', ':::column{width="30%"}', 'a', ':::', ':::column', ':::', '::::'))).toEqual([
      { type: 'columns', children: [{ type: 'column', settings: { width: '30%' }, children: [paragraph(text('a'))] }, { type: 'column' }] },
    ])
    expect(tree(lines('::::tabs', ':::tab{title="One"}', ':::', '::::'))).toEqual([
      { type: 'tabs', children: [{ type: 'tab', settings: { title: 'One' } }] },
    ])
    expect(tree(lines(':::gallery', '::image{file="a.png" caption="A"}', ':::'))).toEqual([
      { type: 'gallery', children: [{ type: 'image', settings: { file: 'a.png', caption: 'A' } }] },
    ])
    expect(tree(lines(':::collapsible{title="More" open}', ':::', '', '::toc{depth=4}'))).toEqual([
      { type: 'collapsible', settings: { title: 'More', open: true } },
      { type: 'toc', settings: { depth: 4 } },
    ])
  })

  test('a toggle can be written out', () => {
    expect(tree(':::collapsible{title="a" open="true"}\n:::')[0]!.settings).toEqual({ title: 'a', open: true })
    expect(tree(':::collapsible{title="a" open="false"}\n:::')[0]!.settings).toEqual({ title: 'a' })
  })

  test('elements work inside lists and quotes', () => {
    expect(tree('- a\n\n  :::box\n  b\n  :::\n')).toHaveLength(1)
    expect(tree('> :::box\n> b\n> :::')).toEqual([{ type: 'quote', children: [{ type: 'box', children: [paragraph(text('b'))] }] }])
  })

  test('footnotes hold formatted text of their own', () => {
    expect(tree('**a:footnote[b *c*]**')).toEqual([
      paragraph(text('a', 'bold'), { type: 'footnote', children: [text('b '), text('c', 'italic')] }),
    ])
  })

  test('ordinary text with colons stays text', () => {
    for (const source of ['Re:Zero at 10:30, note:this', 'a:b[c]{d}', ':smile:', 'x:footnote', '::', 'a ::: b']) {
      expect(tree(source), source).toEqual([paragraph(text(source))])
    }
  })
})

describe('problems', () => {
  test.each([
    ['HTML block', 'a\n\n<div>x</div>', [[3, 'HTML is not supported here. Use an element instead.']]],
    ['HTML in text', 'a <b>c</b>', [[1, 'HTML is not supported here. Use an element instead.']]],
    ['HTML comment', '<!-- x -->', [[1, 'HTML is not supported here. Use an element instead.']]],
    ['level 1 heading', 'a\n\n# T', [[3, 'Start headings at level 2 (##). The page title is level 1.']]],
    ['unknown element', ':::boxx\n:::', [[1, 'There is no element called "boxx".']]],
    ['unknown single-line element', '::boxx', [[1, 'There is no element called "boxx".']]],
    ['closing marker alone', 'a\n\n:::', [[3, 'This ::: does not close anything.']]],
    ['closing marker right after text', 'a\n:::', [[2, 'This ::: does not close anything.']]],
    ['image inside text', 'a ![b](c.png)', [[1, 'Images need their own line.']]],
    ['unsafe link', 'a\n\n[x](javascript:alert(1))', [[3, expect.stringMatching(/A link must start with/)]]],
    ['unknown setting', ':::box{onclick="x"}\n:::', [[1, 'Box has no setting called "onclick".']]],
    ['bad setting value', '\n:::box{color="mauve"}\n:::', [[2, expect.stringMatching(/^Color must be/)]]],
    ['bad number', '::toc{depth="x"}', [[1, expect.stringMatching(/^Deepest level must be/)]]],
    ['bad toggle', ':::collapsible{title="a" open="maybe"}\n:::', [[1, expect.stringMatching(/^Open at first must be/)]]],
    ['element that belongs in another', ':::tab{title="x"}\n:::', [[1, 'Tab can only be used inside Tabs.']]],
    ['label instead of a title', ':::box[Title]\n:::', [[1, expect.stringMatching(/Square brackets/)]]],
    ['Markdown element written as a directive', ':::quote\n:::', [[1, expect.stringMatching(/Markdown/)]]],
    ['code that is never closed', 'a\n\n```\nb\n\n## Rest', [[3, 'This code is never closed. Add ``` on its own line where it should end.']]],
    ['a marker shown as code inside a box', ':::box\n```\n:::\n```\n:::', expect.arrayContaining([[2, expect.stringMatching(/^This code is never closed/)]])],
    ['closing marker right after a table', '| a |\n| - |\n| b |\n:::', [[4, 'This ::: does not close anything.']]],
    ['misspelled element right after a table', '| a |\n| - |\n:::box {title="x"}\nb\n:::', expect.arrayContaining([[3, expect.stringMatching(/^This box cannot be read/)]])],
    ['a byte order mark before an unclosed element', '\ufeff:::box\nhi', [[1, 'This box is never closed. Add ::: on its own line where it should end.']]],
    ['link title', '[a](/b "c")', [[1, expect.stringMatching(/title/)]]],
  ])('%s', (_name, source, expected) => {
    expect(problems(source)).toEqual(expected)
  })

  test('an element that is never closed is reported where it opens', () => {
    const source = lines('a', '', ':::box', 'b', '', 'c', '', 'd', '', 'e')
    expect(problems(source)).toEqual([[3, 'This box is never closed. Add ::: on its own line where it should end.']])
    expect(problems(':::box')).toHaveLength(1)
    expect(problems('> :::box\n> a\n\nb')).toHaveLength(1)
  })

  test('nesting with equal fences explains what to do', () => {
    const found = problems(lines(':::box', ':::box', 'a', ':::', ':::'))
    expect(found[0]).toEqual([2, expect.stringMatching(/more colons/)])
  })

  test('several mistakes are reported in order', () => {
    expect(problems(lines(':::boxx', ':::', '', '# T')).map(([line]) => line)).toEqual([1, 4])
  })

  test('columns point at the mistake', () => {
    const result = parseMarkup('abc ![b](c.png)', coreRegistry)
    expect(!result.ok && result.problems[0]!.column).toBe(5)
  })

  test('huge and deeply nested pages are refused without crashing', () => {
    expect(problems('a'.repeat(1_000_001))).toEqual([[1, 'This page is too large.']])
    const deep = [
      '>'.repeat(5000) + ' a', '> '.repeat(5000) + 'a', '- '.repeat(5000) + 'a', '1. '.repeat(5000) + 'a',
      Array.from({ length: 200 }, (_, i) => ' '.repeat(i * 2) + '- a').join('\n'),
      [...Array.from({ length: 300 }, (_, i) => ':'.repeat(303 - i) + 'box'), ...Array.from({ length: 300 }, (_, i) => ':'.repeat(i + 4))].join('\n'),
      Array.from({ length: 990 }, (_, i) => `${'  '.repeat(i)}- a`).join('\n'),
      Array.from({ length: 600 }, (_, i) => `${'   '.repeat(i)}1. a`).join('\n'),
      '*a **b '.repeat(500) + '** c*'.repeat(500),
      ':footnote['.repeat(500) + ']'.repeat(500),
    ]
    for (const source of deep) expect(problems(source)[0]?.[1], source.slice(0, 20)).toMatch(/nested too deeply/)
  })

  test('hostile text is handled in reasonable time', () => {
    const started = performance.now()
    for (const unit of ['[', '![', '*a ', '**a _', '`a ', '<', ':footnote[', '[a](', '~~a ', '\\', '&', '|', ':::box{']) {
      parseMarkup(unit.repeat(Math.floor(20_000 / unit.length)), coreRegistry)
    }
    expect(performance.now() - started).toBeLessThan(20_000)
  })
})

test('positions give the lines of each block element', () => {
  const result = parseMarkup(lines('## A', '', ':::box', 'b', '', 'c', 'd', ':::'), coreRegistry)
  expect(result.ok && result.positions).toEqual([
    { path: [0], startLine: 1, endLine: 1 },
    { path: [1], startLine: 3, endLine: 8 },
    { path: [1, 0], startLine: 4, endLine: 4 },
    { path: [1, 1], startLine: 6, endLine: 7 },
  ])
})

test('positions follow lists that are joined', () => {
  const result = parseMarkup('- a\n* b\n\nc', coreRegistry)
  expect(result.ok && result.positions.filter((p) => p.path.length === 1)).toEqual([
    { path: [0], startLine: 1, endLine: 2 },
    { path: [1], startLine: 4, endLine: 4 },
  ])
})
