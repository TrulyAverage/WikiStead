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
