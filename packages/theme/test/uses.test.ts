import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { type CssRule, compileCss, readUses, settingsSet, themeSettings } from '../src/index.ts'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const uses = readUses([read('../src/area.css'), read('../../render/src/base.css')])
const of = (setting: string) => uses.filter((use) => use.setting === setting).map(({ selector, property }) => `${selector} ${property}`)

test('every setting is known to end up somewhere', () => {
  for (const [name, { kind }] of Object.entries(themeSettings)) if (kind !== 'image') expect(of(name), name).not.toEqual([])
})

test('uses name the part of a short form that a setting fills', () => {
  expect(of('headerPaper')).toEqual(['.ws-header background-color'])
  expect(of('bodySize')).toEqual(['.ws-page font-size'])
  expect(of('bodyLeading')).toEqual(['.ws-page line-height'])
  expect(of('pageBorder')).toEqual(['.ws-sheet border-width'])
  expect(of('pageBorderInk')).toEqual(['.ws-sheet border-color'])
  expect(of('headerSpace')).toEqual(['.ws-header padding-top', '.ws-header padding-bottom'])
  expect(of('pageSpace')).toEqual(['.ws-sheet padding'])
  // A color that is only mixed into another one is not what someone sees there.
  expect(of('paper')).not.toContainEqual(expect.stringContaining('.ws-box'))
  expect(of('tint')).toHaveLength(1)
  expect(of('boxFill')).toEqual(['.ws-box background-color'])
})

test('a custom property leads to its setting', () => {
  expect(settingsSet('--ws-link')).toEqual(['link'])
  expect(settingsSet('--ws-heading-case')).toEqual(['headingCase'])
  expect(settingsSet('--ink')).toEqual(['ink'])
  expect(settingsSet('--mine')).toEqual([])
})

test('rules say what they match as a whole, and for which screens', () => {
  const rules: CssRule[] = []
  compileCss('.a, .b { & .c { top: 0 } & > [x="&"] { top: 0 } }\n@media (width > 9px) { @media print { p { top: 0 } } q { top: 0 } }', { frame: 'draft' }, rules)
  const root = ':is(.ws-frame.draft,#ws-css)'
  expect(rules.map(({ matches, media }) => [matches, media])).toEqual([
    [`${root} .a,${root} .b`, []], [`:is(${root} .a,${root} .b) .c`, []], [`:is(${root} .a,${root} .b)>[x="&"]`, []],
    [`${root} p`, ['(width>9px)', 'print']], [`${root} q`, ['(width>9px)']],
  ])
  const deep: CssRule[] = []
  compileCss(`${'& & &, & & & {'.repeat(20)}top: 0${'}'.repeat(20)}`, undefined, deep)
  expect(Math.max(...deep.map(({ matches }) => matches.length))).toBeLessThan(40_000)
})
