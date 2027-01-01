import { themeSettings } from '@wikistead/theme'
import { expect, test } from 'vitest'
import { PARTS, partAt } from '../src/lib/theme/parts.ts'

const box = (left: number, top: number, width: number, height: number) => ({ getBoundingClientRect: () => ({ left, top, width, height, right: left + width, bottom: top + height }) })
/** A page of 800 by 600 pixels at 100, 50, with these elements in it. */
function area(elements: Record<string, [number, number, number, number]>): Element {
  const found = (selector: string) => Object.entries(elements).filter(([name]) => selector === name || selector.endsWith(` ${name}`)).map(([, place]) => box(...place))
  return { ...box(100, 50, 800, 600), querySelectorAll: found } as unknown as Element
}
const PAGE = area({ '.ws-header': [100, 50, 300, 200], '.ws-menu': [400, 100, 300, 40], '.ws-sheet': [150, 300, 600, 300], 'blockquote': [200, 400, 200, 50], '.ws-box': [200, 500, 300, 80] })
const at = (x: number, y: number) => partAt(PAGE, x, y)?.part ?? null

test('the smallest part at a place is found', () => {
  expect(at(150, 100)).toBe('header')
  expect(at(450, 120)).toBe('menu')
  // A banner goes on beside and below the menu.
  expect(at(880, 60)).toBe('header')
  expect(at(450, 200)).toBe('header')
  expect(at(120, 500)).toBe('background')
  expect(at(160, 310)).toBe('page')
  expect(partAt(PAGE, 210, 410)).toMatchObject({ part: 'elements', setting: 'quoteStyle' })
  expect(partAt(PAGE, 210, 510)).toMatchObject({ part: 'elements', setting: 'boxFill' })
})

test('a place outside belongs to nothing', () => {
  for (const [x, y] of [[90, 100], [910, 100], [200, 40], [200, 660]] as const) expect(at(x, y)).toBeNull()
})

test('every part leads to a setting of that part', () => {
  for (const { part, setting } of PARTS) expect(themeSettings[setting]?.part, setting).toBe(part)
  // The background is what is left.
  expect(new Set(PARTS.map(({ part }) => part)).size).toBe(6)
})
