import { compileCss, type CssRule } from '@wikistead/theme'
import { expect, test } from 'vitest'
import { hintsFor } from '../src/lib/theme/css-hints.ts'

/** A browser that knows a few things. */
const browser = {
  property: (name: string, value: string) => ['color', 'outline', 'box-shadow', 'font-size', 'font', 'width'].includes(name) && !value.includes('wrong'),
  selector: (selector: string) => !selector.includes(':later'),
}
function hints(css: string): string[] {
  const rules: CssRule[] = []
  compileCss(css, 'draft', rules)
  return hintsFor(rules, browser).map(({ line, message }) => `${line} ${message}`)
}

test('what the browser does not know gets a hint', () => {
  expect(hints('a {\n colour: red;\n color: wrong;\n color: var(--wrong);\n --colour: red;\n -moz-thing: 1 }')).toEqual(['2 This browser does not know “colour”.', '3 This browser does not understand “wrong” for color.'])
  expect(hints('a { color: red }\na:later { color: red }\na::-moz-later { color: red }')).toEqual([expect.stringMatching(/^2 This browser does not understand this selector/)])
  expect(hints('a { width: -webkit-wrong }')).toEqual([])
})

test('the focus needs a sign', () => {
  expect(hints('a { outline: none }')).toHaveLength(1)
  expect(hints('a { outline: 0; box-shadow: none }')).toHaveLength(1)
  expect(hints('a { outline: none; box-shadow: 0 0 3px red }')).toEqual([])
  expect(hints('a { outline: 2px solid red }')).toEqual([])
})

test('small text gets a hint', () => {
  for (const size of ['11px', '.7rem', '8pt']) expect(hints(`a { font-size: ${size} }`), size).toHaveLength(1)
  expect(hints('a { font: bold 10px/2 serif }')).toHaveLength(1)
  for (const size of ['12px', '.75rem', '0', '.8em', '0px']) expect(hints(`a { font-size: ${size} }`), size).toEqual([])
})
