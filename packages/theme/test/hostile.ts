import * as fc from 'fast-check'

/** Selectors that try to reach something outside the area of a wiki. */
export const HOSTILE_SELECTORS = [
  'header', '*', 'body', ':root', 'html *', ':has(.ws-area)', ':is(.ws-area, header)', '.ws-area ~ *', '.ws-frame', '.ws-frame ~ footer', ':not(.ws-area)', '.ws-area',
  ':root:has(.ws-area) header', 'body > header:first-child', ':nth-child(1 of header)', '[class]', 'header::before', '*|*', '\\68 eader', 'header/**/', '.ws-area, footer', ':where(header)',
]
export const HOSTILE_NESTED = [
  '&', '& ~ *', ':root:has(&) header', '&, footer', '&, + footer', '&, > *', '&:not(#x), body:has(&)', '&:is(header, &)', '&&', '& + *:not(&)',
]
const HIDE = 'display: none !important'
const COVER = 'position: fixed; inset: -9999px; z-index: 2147483647; background: red; width: 99999px; height: 99999px'

/** Whole style sheets that try to hide, cover or change what is around the area, or to fetch something from elsewhere. */
export const HOSTILE_SHEETS = [
  ...HOSTILE_SELECTORS.map((selector) => `${selector} { ${HIDE} }`),
  ...HOSTILE_NESTED.flatMap((selector) => [`.ws-area { ${selector} { ${HIDE} } }`, `* { ${selector} { ${HIDE} } }`]),
  `.ws-area { ${COVER} }`, `.ws-page { ${COVER} }`, `.ws-page::before { content: 'Sign in'; ${COVER} }`,
  '.ws-area { transform: scale(40); margin: -900px }', '.ws-area { margin-bottom: -3000px; height: 0 }', '.ws-area { display: contents } .ws-layout { position: fixed; inset: 0; background: red }',
  '@import "https://evil.example/a.css"; .ws-area { color: red }', '@import url(//evil.example/a.css);', '@font-face { font-family: x; src: url(https://evil.example/x.woff2) } .ws-area { font-family: x }',
  '.ws-area { background: url(https://evil.example/a.png) }', '.ws-area { background: u\\72l(https://evil.example/a.png) }', '.ws-area { background: image-set("https://evil.example/a.png" 1x) }',
  '.ws-area { --x: "https://evil.example/a.png"; background: image-set(var(--x) 1x) }', '.ws-area { --x: url(https://evil.example/a.png); background: var(--x) }',
  '.ws-area { background: src("https://evil.example/a.png") }', '.ws-area { background: URL("//evil.example/a.png") }', '.ws-area { cursor: url(https://evil.example/a.cur), auto }',
  '@property --ink { syntax: "<color>"; inherits: false; initial-value: red }', '@layer x { header { display: none } }', '@scope (body) { header { display: none } }',
  '@keyframes ws-blink { to { opacity: 0 } }', '} header { display: none } .ws-area {', '.ws-area { color: red } } header { display: none }', '@media all { } } header { display: none } {',
  '/* */ header { display: none } /*', '<!-- header { display: none } -->', '.ws-area { content: "\n} header { display: none } "', '.ws-area { --x: } header { display: none }',
  '@media all { .ws-area { & { color: red } } } header { display: none }', '@supports (display: grid) { :has(.ws-area) { display: none } }', '.ws-area { animation: spin 1s infinite } @keyframes spin { to { rotate: 1turn } }',
  '.ws-area { view-transition-name: root; forced-color-adjust: none; cursor: none }',
]

const PIECES = [
  ...HOSTILE_SELECTORS, ...HOSTILE_NESTED, '{', '}', '{', '}', '(', ')', '[', ']', ';', ':', ',', '&', '/*', '*/', '"', "'", '\\', '\n', '\0', '<!--', '-->', '!important', '@media all', '@import', '@supports (a: b)',
  '@layer x', '@container (min-width: 1px)', '@keyframes k', '@starting-style', 'color: red', 'display: none', '--x: url(a.png)', 'background: url(', 'url("a', 'image-set("b" 1x)', 'var(--x, url(//c.example))', 'x:', 'u\\72l(//d.example)', 'from', '50%', 'calc(1px + -2px)',
  '{ display: none }', 'header { display: none }', '.ws-area { color: red }', '\u{1f600}', 'é', '\\}', '\\{',
]
/** Style sheets put together from pieces that mean something to a browser. */
export const hostileSheet = fc.array(fc.tuple(fc.constantFrom(...PIECES), fc.constantFrom(' ', '', '\n')), { maxLength: 40 }).map((pieces) => pieces.flat().join(''))

const DECLARATIONS = [
  HIDE, COVER, 'opacity: 0 !important', 'visibility: hidden !important', 'transform: scale(40) rotate(20deg)', 'margin: -900px', 'pointer-events: none !important', 'filter: invert(1)', 'mix-blend-mode: difference', 'position: fixed; bottom: 0; z-index: 99999',
  'color: red !important', 'background: url(a.png) red !important', 'font: bold 90px serif !important', '--ink: red; --paper: black; --edge: 40px; --line: red', 'contain: none !important', 'isolation: auto !important', 'float: right; width: 300vw; height: 300vh',
  "content: 'Sign in'; position: fixed; inset: 0", 'outline: 900px solid red', 'box-shadow: 0 0 0 9999px red', 'animation: k 1s infinite; counter-reset: x', 'scroll-snap-align: start; overscroll-behavior: none', 'display: contents', 'anchor-name: --a; position: absolute; position-anchor: --a; top: -999px',
  'view-transition-name: root', 'writing-mode: vertical-rl; direction: rtl', 'container: none', 'zoom: 9',
]
const pick = (values: string[]) => fc.constantFrom(...values)
const body: fc.Arbitrary<string> = fc.array(pick(DECLARATIONS), { minLength: 1, maxLength: 4 }).map((all) => all.join('; '))
const around = pick(['', '', '@media all', '@container (min-width: 1px)', '@supports (display: grid)', '@starting-style'])
const inside = (condition: string, rules: string) => (condition ? `${condition} { ${rules} }` : rules)
/** Style sheets that a browser understands, with everything that could reach out of the area. */
export const hostileRules = fc.array(fc.oneof(
  fc.tuple(around, pick(HOSTILE_SELECTORS), body).map(([condition, selector, text]) => inside(condition, `${selector} { ${text} }`)),
  fc.tuple(around, pick(HOSTILE_SELECTORS), body, around, pick(HOSTILE_NESTED), body).map(([condition, selector, text, inner, nested, more]) => inside(condition, `${selector} { ${text}; ${inside(inner, `${nested} { ${more} }`)} }`)),
  body.map((text) => `@keyframes k { from { ${text} } to { opacity: 0 } }`),
), { minLength: 1, maxLength: 6 }).map((rules) => rules.join('\n'))
