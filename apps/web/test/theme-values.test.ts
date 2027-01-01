import { allValues, themeSettings, type ThemeValues } from '@wikistead/theme'
import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { anyTheme } from '../../../packages/theme/test/any-theme.ts'
import { backTo, inWords, readTheme } from '../src/lib/theme/values.ts'

/** What a browser sends for a form that shows these values. */
function filled(values: ThemeValues): Map<string, string> {
  const fields = new Map<string, string>()
  const all = allValues(values)
  for (const [name, setting] of Object.entries(themeSettings)) {
    const value = values[name] ?? setting.default
    if (setting.kind === 'toggle') {
      if (value) fields.set(`set:${name}`, 'on')
    } else fields.set(`set:${name}`, String(all[name]))
    if (setting.kind !== 'color') continue
    fields.set(`pick:${name}`, String(all[name]))
    fields.set(`was:${name}`, String(all[name]))
    if (setting.follows && value === '') fields.set(`same:${name}`, 'on')
  }
  return fields
}
const read = (fields: Map<string, string>) => readTheme((name) => fields.get(name) ?? '')

test('a form gives back the values it shows', async () => {
  await fc.assert(fc.property(anyTheme, (values) => {
    const expected = Object.fromEntries(Object.entries(values).filter(([name, value]) => value !== themeSettings[name]!.default))
    expect(read(filled(values))).toEqual({ values: expected, wrong: {} })
  }), { numRuns: 500 })
})

test('of the two fields for a color, the one that changed counts', () => {
  const change = (values: ThemeValues, changes: Record<string, string | null>) => {
    const fields = filled(values)
    for (const [name, value] of Object.entries(changes)) if (value === null) fields.delete(name); else fields.set(name, value)
    return read(fields).values
  }
  expect(change({}, { 'pick:ink': '#123456' })).toEqual({ ink: '#123456' })
  expect(change({}, { 'set:ink': ' #ABCDEF ' })).toEqual({ ink: '#abcdef' })
  expect(change({}, { 'set:ink': 'abcdef' })).toEqual({ ink: '#abcdef' })
  // A color that follows another gets its own as soon as someone chooses one, or says that it is not the same.
  expect(change({}, { 'pick:headingInk': '#123456' })).toEqual({ headingInk: '#123456' })
  expect(change({}, { 'same:headingInk': null })).toEqual({ headingInk: '#1e2225' })
  expect(change({ headingInk: '#123456' }, { 'same:headingInk': 'on' })).toEqual({})
  // The one it follows can change at the same time.
  expect(change({}, { 'set:ink': '#000000' })).toEqual({ ink: '#000000' })
})

test('wrong values are named and do not take the others with them', () => {
  const fields = filled({ bodySize: 20 })
  for (const [name, value] of [['ink', 'red'], ['corners', ''], ['tint', '4.5'], ['bannerImage', 'a/b.png'], ['menuPlace', 'x']]) fields.set(`set:${name}`, value!)
  const { values, wrong } = read(fields)
  expect(values).toEqual({ bodySize: 20 })
  expect(Object.keys(wrong).sort()).toEqual(['bannerImage', 'corners', 'ink', 'menuPlace', 'tint'])
  expect(wrong.corners).toBe('Round corners of the page must be a whole number from 0 to 40.')
})

test('a setting goes back to what readers see, and then to the default', () => {
  expect(backTo('bodySize', 20, { bodySize: 18 })).toBe(18)
  expect(backTo('bodySize', 18, { bodySize: 18 })).toBe(17)
  expect(backTo('bodySize', 17, { bodySize: 18 })).toBe(18)
  expect(backTo('bodySize', 17, {})).toBeNull()
  expect(backTo('headingInk', '#123456', {})).toBe('')
  expect(backTo('showDescription', true, { showDescription: true })).toBe(false)
})

test('values are said in words', () => {
  expect(inWords('bodySize', 18)).toBe('18')
  expect(inWords('headingInk', '')).toBe('same as Text')
  expect(inWords('ink', '#123456')).toBe('#123456')
  expect(inWords('menuPlace', 'left')).toBe('On the left')
  expect(inWords('showDescription', false)).toBe('off')
  expect(inWords('headingFont', '')).toBe('same as around it')
  expect(inWords('headingFont', 'literata')).toBe('Literata')
  expect(inWords('logo', '')).toBe('none')
  expect(inWords('logo', 'pier.png')).toBe('pier.png')
})
