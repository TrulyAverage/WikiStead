import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { changedParts, changedSettings, contrast, fixColor, hardToRead, mergeThemes, type Pair, STARTERS, type ThemeValues } from '../src/index.ts'
import { anyTheme } from './any-theme.ts'

const key = ({ text, behind }: Pair) => `${text} on ${behind}`
const GRAYS = [...Array(256).keys()].map((value) => `#${value.toString(16).padStart(2, '0').repeat(3)}`)
/** Whether a color solves everything about one setting and breaks nothing else. */
function solves(values: ThemeValues, setting: string, color: string): boolean {
  const before = new Set(hardToRead(values).map(key))
  return hardToRead({ ...values, [setting]: color }).every((pair) => pair.text !== setting && before.has(key(pair)))
}

test('a color that is hard to read gets the closest one that is not', () => {
  const fixed = fixColor({ ink: '#999999' }, 'ink')!
  expect(solves({ ink: '#999999' }, 'ink', fixed)).toBe(true)
  // Dark enough for the darkest box, and not darker.
  expect(contrast(fixed, '#ffffff')).toBeLessThan(6)
  expect(fixColor({}, 'ink')).toBe('#1e2225')
})

test('a narrow range of colors is found, and nothing where there is none', () => {
  // Boxes without a color of their own, so that only the page and code count.
  const plain = Object.fromEntries(['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'].map((name) => [name, '#ffffff']))
  const values = { ...plain, paper: '#000000', tint: 0, softInk: '#ffffff', link: '#808080', headingInk: '#ffffff' }
  expect(fixColor({ ...values, codePaper: '#ffffff', link: '#ff0000' }, 'link')).not.toBeNull()
  expect(fixColor({ ...values, codePaper: '#b0b0b0' }, 'link')).toBeNull()
})

test('a gray helps where no lighter or darker shade of the color does', () => {
  const values: ThemeValues = {
    softInk: '#610cb3', paper: '#d9e3f8', line: '#00000c', link: '#5c7af5', red: '#fffffe', yellow: '#fffff0', green: '#fffff0', teal: '#122069', blue: '#ce8966', purple: '#0ce9ce', pink: '#c44c17', gray: '#8b04d4', headingInk: '#000002', tint: 16, boxTitle: 'bar',
  }
  expect(solves(values, 'purple', '#787878')).toBe(true)
  const fixed = fixColor(values, 'purple')
  expect(fixed).not.toBeNull()
  expect(solves(values, 'purple', fixed!)).toBe(true)
})

test('a fix solves its setting and causes nothing new', async () => {
  await fc.assert(fc.property(anyTheme, fc.nat(), (values, at) => {
    const settings = [...new Set(hardToRead(values).map(({ text }) => text))]
    if (settings.length === 0) return
    const setting = settings[at % settings.length]!
    const color = fixColor(values, setting)
    if (color) expect(solves(values, setting, color)).toBe(true)
    else for (const gray of GRAYS.filter((_, index) => index % 15 === 0)) expect(solves(values, setting, gray), gray).toBe(false)
  }), { numRuns: 500 })
}, 60_000)

test('finding a color is fast enough to do it with every change', async () => {
  const themes = await fc.sample(anyTheme, { numRuns: 100, seed: 3 })
  const start = performance.now()
  let fixes = 0
  for (const values of themes) for (const setting of ['ink', 'link', 'red']) { fixColor(values, setting); fixes++ }
  expect((performance.now() - start) / fixes).toBeLessThan(10)
})

test('only settings that differ count as changed', () => {
  expect(changedSettings({}, {})).toEqual([])
  expect(changedSettings({ ink: '#000000', bodySize: 18 }, { ink: '#000000', corners: 4 })).toEqual(['bodySize', 'corners'])
  expect(changedSettings({}, { bodySize: 17 })).toEqual([])
})

const look = (values: ThemeValues, css = '') => ({ values, css })

test('changes to different settings are joined', () => {
  const base = { ink: '#000000', bodySize: 18 }
  expect(mergeThemes(look(base), look({ ...base, corners: 4 }), look({ ink: '#222222', bodySize: 18 })))
    .toEqual({ ...look({ ink: '#222222', bodySize: 18, corners: 4 }), changed: ['ink'], conflicts: [] })
  // Going back to the default is a change as well.
  expect(mergeThemes(look(base), look(base), look({ ink: '#000000' }))).toEqual({ ...look({ ink: '#000000' }), changed: ['bodySize'], conflicts: [] })
})

test('a setting that both changed is mine until someone decides', () => {
  expect(mergeThemes(look({}), look({ bodySize: 20, corners: 3 }), look({ bodySize: 22, corners: 3 })))
    .toEqual({ ...look({ bodySize: 20, corners: 3 }), changed: ['bodySize', 'corners'], conflicts: [{ setting: 'bodySize', mine: 20, theirs: 22 }] })
  expect(mergeThemes(look({ bodySize: 20 }), look({}), look({ bodySize: 22 }))).toMatchObject({ values: {}, conflicts: [{ setting: 'bodySize', mine: 17, theirs: 22 }] })
})

test('CSS is joined as a whole', () => {
  expect(changedParts(look({ bodySize: 18 }, 'a'), look({}, 'b'))).toEqual(['bodySize', 'css'])
  expect(mergeThemes(look({}, 'a'), look({ bodySize: 18 }, 'a'), look({}, 'b'))).toEqual({ ...look({ bodySize: 18 }, 'b'), changed: ['css'], conflicts: [] })
  expect(mergeThemes(look({}, 'a'), look({}, 'b'), look({ bodySize: 18 }, 'a'))).toEqual({ ...look({ bodySize: 18 }, 'b'), changed: ['bodySize'], conflicts: [] })
  expect(mergeThemes(look({}, 'a'), look({}, 'b'), look({}, 'c'))).toEqual({ ...look({}, 'b'), changed: ['css'], conflicts: [{ setting: 'css', mine: 'b', theirs: 'c' }] })
  expect(mergeThemes(look({}, 'a'), look({}, 'b'), look({}, 'b')).conflicts).toEqual([])
})

test('joining themes never loses a change', async () => {
  const anyLook = fc.record({ values: anyTheme, css: fc.constantFrom('', 'a', 'b') })
  await fc.assert(fc.property(anyLook, anyLook, anyLook, (base, mine, theirs) => {
    expect(changedParts(mergeThemes(base, base, theirs), theirs)).toEqual([])
    expect(changedParts(mergeThemes(base, mine, base), mine)).toEqual([])
    const [one, other] = [mergeThemes(base, mine, theirs), mergeThemes(base, theirs, mine)]
    expect(one.conflicts).toEqual(other.conflicts.map(({ setting, mine, theirs }) => ({ setting, mine: theirs, theirs: mine })))
    expect(changedParts(one, other)).toEqual(one.conflicts.map(({ setting }) => setting))
  }))
})

test('the finished themes need no fix', () => {
  for (const { values } of Object.values(STARTERS)) expect(fixColor(values, 'ink')).toBe((values as ThemeValues).ink ?? '#1e2225')
})
