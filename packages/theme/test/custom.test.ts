import parse from 'css-tree/parser'
import walk from 'css-tree/walker'
import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { compileCss, type CssPlace, MOST_CSS } from '../src/index.ts'
import { HOSTILE_SHEETS, hostileRules, hostileSheet } from './hostile.ts'

const TOP = ':is(.ws-frame,#ws-css) '
const clean = (source: string, place?: CssPlace) => {
  const { css, problems } = compileCss(source, place)
  expect(problems).toEqual([])
  return css.trim()
}
const messages = (source: string) => compileCss(source).problems.map(({ line, column, message }) => `${line}:${column} ${message}`)

test('every selector is limited to the frame around the area', () => {
  expect(clean('.ws-box, body > p { color: red }')).toBe(`${TOP}.ws-box,${TOP}body>p{color:red}`)
  expect(clean('.ws-area { color: red }', { frame: 'draft' })).toBe(':is(.ws-frame.draft,#ws-css) .ws-area{color:red}')
  expect(clean('@media (min-width: 600px) { p { color: red } }')).toBe(`@media (min-width:600px){${TOP}p{color:red}}`)
  expect(clean('@container ws-area (min-width: 9px) { p { a: b } }')).toContain(`{${TOP}p{a:b}}`)
  expect(clean('@supports (display: grid) { p { a: b } } @starting-style { p { a: b } }')).toBe(`@supports (display:grid){${TOP}p{a:b}}\n@starting-style{${TOP}p{a:b}}`)
})

test('nested rules stay below the rule they are in', () => {
  expect(clean('p { color: red; &:hover { a: b } & > i, b { a: b } }')).toBe(`${TOP}p{color:red;&:hover{a:b}&>i,& b{a:b}}`)
  expect(clean('p { &, > b, + footer { a: b } }')).toBe(`${TOP}p{&,&>b,&+footer{a:b}}`)
  expect(clean('p { &, body:has(&), :root & { a: b } }')).toBe(`${TOP}p{&,:where(.ws-frame) body:has(&),:where(.ws-frame) :root &{a:b}}`)
  expect(clean('p { @media print { color: red; & i { a: b } } @container (width > 3px) { a: b } @supports (a: b) { c: d } }')).toContain(`@media print{color:red;& i{a:b}}`)
  expect(messages('p {\n  b { color: red }\n}')).toEqual(['2:3 Start nested rules with &, such as “& b”.'])
  expect(messages('+ footer { color: red }')).toHaveLength(1)
})

test('animations keep their steps', () => {
  expect(clean('@keyframes float { from, 50% { top: 0 } to { top: 1px } } p { animation: float 2s }')).toBe(`@keyframes float{from,50%{top:0}to{top:1px}}\n${TOP}p{animation:float 2s}`)
  expect(messages('@keyframes ws-blink { to { top: 0 } }')).toEqual(['1:1 Names that start with ws- belong to WikiStead. Call the animation something else.'])
  expect(messages('p { @keyframes x { to { top: 0 } } }')).toHaveLength(1)
})

test('images are those of the wiki', () => {
  const { css, images, problems } = compileCss('p { background: url(banner.png), URL("Old pier (1).png"); --x: image-set("a.png" 1x, url(b.png) 2x) }')
  expect(problems).toEqual([])
  expect(css).toContain('background:url("/-/theme/image/banner.png"),url("/-/theme/image/Old%20pier%20(1).png")')
  expect(css).toContain('image-set(url("/-/theme/image/a.png")1x,url("/-/theme/image/b.png")2x)')
  expect(images).toEqual(['banner.png', 'Old pier (1).png', 'a.png', 'b.png'])
  for (const address of ['https://evil.example/a.png', '//evil.example/a.png', 'data:image/png,x', '/a.png', '#x', 'a/b.png', '', '"HTTP:x"']) {
    expect(messages(`p { color: red; background: url(${address}) }`), address).toEqual(['1:17 Use the name of an image of this wiki, such as url(banner.png).'])
  }
})

test('what could fetch something or reach further is refused with its place', () => {
  const files = 'CSS cannot load files from elsewhere. Write the rules here, and choose one of the built-in fonts.'
  expect(messages('p { a: b }\n  @import "x.css";')).toEqual([`2:3 ${files}`])
  expect(messages('@font-face { src: url(x) }')).toEqual([`1:1 ${files}`])
  for (const name of ['layer', 'scope', 'property', 'counter-style', 'page', 'charset', 'namespace', 'view-transition', 'nonsense']) expect(messages(`@${name} x { }`), name).toEqual([`1:1 CSS here cannot use @${name}.`])
  expect(messages('@layer a, b;')).toEqual(['1:1 CSS here cannot use @layer.'])
  for (const name of ['src', 'element', 'paint', '-moz-element', 'image']) expect(messages(`p { a: ${name}("x") }`), name).toEqual([`1:5 CSS here cannot use ${name}().`])
  expect(messages('p { a: image-set(var(--x) 1x) }')).toEqual(['1:5 Write the names of images directly into image-set().'])
  expect(messages('p { Forced-Color-Adjust: none }')).toEqual(['1:5 Readers who need high contrast choose their own colors. Remove this line.'])
  for (const text of ['p { background: u\\72l(x) }', 'p { \\63olor: red }', '@\\69mport "x";', 'p { color: r\\65 d }', 'p { a: \\66oo(1) }']) expect(messages(text), text).toHaveLength(1)
})

test('what cannot be read names its place', () => {
  expect(messages('p { color: red }\n}\nb { a: b }')).toEqual(['2:1 There is no { that this } could close.'])
  expect(messages('b { a: b }\np { color: red')).toEqual(['2:3 This { is never closed.'])
  expect(messages('b { a: b }\n/* x')).toEqual(['2:1 This comment is never closed.'])
  expect(messages('p { content: "x\n }')).toHaveLength(1)
  expect(messages('p { nonsense; color: red }')).toEqual(['1:5 This cannot be read.'])
  expect(messages('p { color: if(x: red) }')).toHaveLength(1)
  expect(messages('p:: { a: b }')).toHaveLength(1)
  expect(messages('p { a: b\0 }')).toHaveLength(1)
  for (const condition of ['@supports font-tech(color-COLRv1)', '@media (400px <= width < 900px) and (hover)', '@supports selector(:has(a)) and (not (display: x))', '@container style(--x: 1)', '@container ws-area (width > 30em) or (height > 3em)', '@media screen, print and (orientation: landscape)']) clean(`${condition} { p { a: b } }`)
  expect(messages('<!-- p { a: b } -->').length).toBeGreaterThan(0)
  expect(messages('p { color: red !ie }')).toHaveLength(1)
  expect(messages('p { *zoom: 1 }')).toHaveLength(1)
})

test('a mistake takes only its own line or rule with it', () => {
  const { css } = compileCss('a { color: red; background: url(//x); top: 0 } @import "x"; b:: { a: b } i { top: 1px } u { top: 2px')
  expect(css).toBe(`${TOP}a{color:red;top:0}\n${TOP}i{top:1px}\n`)
})

test('ordinary CSS comes through', () => {
  for (const text of ['color: oklch(from red l c h / 50%)', 'width: calc(100% - 2 * var(--ws-gap, 1rem))', "grid-template: 'a b' auto / 1fr 2fr", 'margin: -1px +2px', '--empty:', 'transition: color .2s cubic-bezier(.1,-.6,.2,0)',
    'content: "\\201C" counter(x) " / "', 'aspect-ratio: 16/9', 'color: red !important', 'font: italic 1rem/1.5 serif', '-webkit-line-clamp: 3', 'background: linear-gradient(to right, #fff8, transparent 50%)', 'width: 1e3px', 'color: var(--x,)']) {
    const first = clean(`p { ${text} }`)
    expect(first).toContain(text.slice(0, text.indexOf(':')))
    expect(parse(first)).toBeTruthy()
  }
  for (const selector of ['.ws-box:nth-child(2n + 1 of .x)::before', 'a[href^="http" i]:not(:hover, :focus-visible)', '.ws-page :is(h2, h3) + p', '::selection', 'p:lang(de)', '.a\\:b', 'details[open] > summary::marker', '::part(x)']) clean(`${selector} { a: b }`)
  expect(compileCss('')).toEqual({ css: '', problems: [], images: [], fonts: [], sets: [] })
  expect(compileCss('/* only\na note */').problems).toEqual([])
})

test('built-in fonts can be written by their names', () => {
  const { css, fonts } = compileCss('h2 { font-family: Grenze Gotisch, serif } h3 { font: 700 1rem "fraunces" } .ws-area { --ws-body-font: "Literata", serif }')
  expect(css).toContain('font-family:"WS Grenze Gotisch",serif')
  expect(css).toContain('"WS Fraunces"')
  expect(css).toContain('"WS Literata"')
  expect(fonts.sort()).toEqual(['fraunces', 'grenze', 'literata'])
})

test('says which custom properties it sets', () => {
  expect(compileCss('p { top: 0 }\n.ws-area {\n  --ws-link: red;\n  --ws-link: blue; & b { --Own: 1 } }').sets).toEqual([{ property: '--ws-link', line: 3 }, { property: '--Own', line: 4 }])
})

/** What the parser says about conditions it does not know. It keeps them, and browsers decide. */
const CONDITION_NOTES = /^(Unknown feature|Colon is expected)/

/** Everything a style sheet contains that could matter outside of it. */
function inspect(css: string, root = '.ws-frame'): void {
  const inFrame = (selector: string) => selector.startsWith(`:is(${root},#ws-css) `) || selector.startsWith('&') || selector.startsWith(`:where(${root}) `)
  const errors: string[] = []
  const tree = parse(css, { parseCustomProperty: true, onParseError: ({ message }) => { if (!CONDITION_NOTES.test(message)) errors.push(message) } })
  expect(errors, css).toEqual([])
  const steps = new Set()
  walk(tree, (node) => {
    if (node.type === 'Atrule') {
      expect(['media', 'container', 'supports', 'starting-style', 'keyframes']).toContain(node.name.toLowerCase())
      if (node.name.toLowerCase() === 'keyframes') node.block!.children.forEach((rule) => steps.add(rule))
    }
    if (node.type === 'Url') expect(node.value).toMatch(/^\/-\/theme\/image\/[\w.~!*'()%-]+$/)
    if (node.type === 'Function') expect(node.name).toMatch(/^[a-z-][\w-]*$/i)
  })
  for (const part of css.replace(/\\./gs, 'x').match(/[^{};]+(?=\{)/g) ?? []) {
    if (part.trim().startsWith('@') || /^[\d.%,a-z\s]*$/i.test(part)) continue
    expect(inFrame(part.trim()), part).toBe(true)
  }
}

test.each(HOSTILE_SHEETS)('limits %s', (source) => inspect(compileCss(source).css))

const BOX = ':is(.ws-frame, .ws-stage) .ws-in-card'
test('the CSS of an element stays in the boxes around it', async () => {
  const within = { within: 'ws-in-card' }
  expect(clean('.ws-own-card, h3 { color: red; &, :root & { top: 0 } }', within)).toBe(`:is(${BOX},#ws-css) .ws-own-card,:is(${BOX},#ws-css) h3{color:red;&,:where(${BOX}) :root &{top:0}}`)
  for (const source of HOSTILE_SHEETS) inspect(compileCss(source, within).css, BOX)
  await fc.assert(fc.property(hostileSheet, (source) => inspect(compileCss(source, within).css, BOX)), { numRuns: 1000, seed: 7 })
}, 60_000)

test('whatever someone writes, the result is harmless and can be read again', async () => {
  await fc.assert(fc.property(hostileSheet, (source) => inspect(compileCss(source).css)), { numRuns: 1000, seed: 7 })
  await fc.assert(fc.property(hostileRules, (source) => inspect(compileCss(source).css)), { numRuns: 1000, seed: 7 })
}, 60_000)

test('very large and very deep text is refused quickly', () => {
  const sheets = ['('.repeat(MOST_CSS), 'a{'.repeat(MOST_CSS / 2), `p${':is(p'.repeat(20_000)}`, `${'.a'.repeat(49_000)}{a:b}`, 'x;'.repeat(50_000), 'p{a:b;'.repeat(16_000), '@media all{'.repeat(9000), '/*'.repeat(50_000), '"\n'.repeat(50_000), 'p{x;}'.repeat(20_000), ':('.repeat(50_000), 'p{&,'.repeat(25_000), 'a,'.repeat(50_000), '\\'.repeat(MOST_CSS), `p{font-family:${'b '.repeat(40_000)}}`, '}'.repeat(MOST_CSS)]
  for (const source of sheets) {
    const before = performance.now()
    compileCss(source)
    expect(performance.now() - before, source.slice(0, 20)).toBeLessThan(1500)
  }
  expect(messages('é'.repeat(MOST_CSS / 2 + 1))).toEqual(['1:1 This is too long. CSS can have 100 KB.'])
})
