import { expect, test } from 'vitest'
import { compileCss, type CssRule } from '../src/index.ts'

const rulesOf = (text: string) => {
  const rules: CssRule[] = []
  compileCss(text, undefined, rules)
  return rules
}

test('every rule is told with its lines', () => {
  expect(rulesOf('a {\n  color: RED;\n  & b { top: 0 !important }\n  left: 1px }\n@media print { p, q { --x: 1 } }\n@keyframes k { from { top: 2px } }')).toMatchObject([
    { selector: 'a', line: 1, column: 1, declarations: [{ property: 'color', value: 'RED', line: 2, column: 3 }, { property: 'left', value: '1px', line: 4, column: 3 }] },
    { selector: '& b', line: 3, column: 3, declarations: [{ property: 'top', value: '0', line: 3, column: 9 }] },
    { selector: 'p,q', line: 5, declarations: [{ property: '--x', value: '1' }] },
    { selector: '', line: 6, declarations: [{ property: 'top', value: '2px' }] },
  ])
})

test('what is refused is left out', () => {
  expect(rulesOf('a { background: url(//x); top: 0 }\n\\61 { ] }')).toMatchObject([{ selector: 'a', declarations: [{ property: 'top' }] }])
})
