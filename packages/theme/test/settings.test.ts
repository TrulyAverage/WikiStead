import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { checkTheme, themeSettings } from '../src/index.ts'
import { anyTheme } from './any-theme.ts'

test('a theme without values is valid', () => {
  expect(checkTheme({})).toEqual({ ok: true, values: {} })
})

test('each wrong value is named', () => {
  const wrong = { paper: '#FFF', ink: 'red;}', bodySize: 400, corners: 1.5, menuPlace: 'below', headerLine: 'yes', bodyFont: 'comic', shade: '#000000', constructor: 1 }
  const result = checkTheme(wrong)
  expect(!result.ok && result.problems.map(({ setting }) => setting).sort()).toEqual(Object.keys(wrong).sort())
  expect(!result.ok && result.problems.find(({ setting }) => setting === 'bodySize')?.message).toBe('Size of text must be a whole number from 14 to 24.')
  for (const other of [null, [], 'text', 3]) expect(checkTheme(other).ok).toBe(false)
  expect(checkTheme(JSON.parse('{"__proto__": 1}')).ok).toBe(false)
})

test('only what differs from the default is kept, in lower case', () => {
  expect(checkTheme({ paper: '#FFFFFF', ink: '#AABBCC', bodySize: 17, menuPlace: 'beside' })).toEqual({ ok: true, values: { ink: '#aabbcc' } })
})

test('a color that follows another can be left empty, others cannot', () => {
  expect(checkTheme({ headingInk: '' })).toEqual({ ok: true, values: {} })
  expect(checkTheme({ paper: '' }).ok).toBe(false)
})

test('checking a checked theme changes nothing', () => {
  fc.assert(fc.property(anyTheme, (values) => {
    const once = checkTheme(values)
    expect(once.ok).toBe(true)
    expect(checkTheme(once.ok && once.values)).toEqual(once)
  }))
})

test('released defaults never change, because wikis only store what differs from them', async () => {
  const defaults = Object.fromEntries(Object.entries(themeSettings).map(([name, setting]) => [name, setting.default]))
  await expect(`${JSON.stringify(defaults, null, 2)}\n`).toMatchFileSnapshot('defaults.json')
})
