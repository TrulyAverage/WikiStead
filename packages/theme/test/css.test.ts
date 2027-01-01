import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { checkTheme, themeCss, themeSettings } from '../src/index.ts'
import { anyTheme } from './any-theme.ts'

const read = (path: string) => readFileSync(join(import.meta.dirname, path), 'utf8')
const sheets = read('../src/area.css') + read('../../render/src/base.css')

test('a theme without values leaves everything as it is', () => {
  expect(themeCss({})).toBe('')
})

test('values become custom properties of the area', () => {
  const css = themeCss({ paper: '#10181c', bodySize: 20, pageBorder: 3 })
  expect(css).toMatch(/^\.ws-area \{/)
  expect(css).toContain('--ws-paper: #10181c;')
  expect(css).toContain('--ws-body-size: 1.25rem;')
  expect(css).toContain('--ws-page-border: 3px;')
})

test('no theme can break out of its rules', () => {
  const allowed = /^[\w\s#.,:;%()'"{}@>*+/=!~\[\]-]*$/
  fc.assert(fc.property(anyTheme, (values) => {
    const checked = checkTheme(values)
    const css = themeCss(checked.ok ? checked.values : {})
    expect(css).toMatch(allowed)
    expect(css).not.toMatch(/undefined|NaN|url\(|\/\*|;;/)
    let depth = 0
    for (const character of css) {
      if (character === '{') depth++
      if (character === '}') depth--
      expect(depth).toBeGreaterThanOrEqual(0)
    }
    expect(depth).toBe(0)
  }), { numRuns: 2000 })
})

test('every setting changes the CSS, and every property it sets is used', () => {
  for (const [name, setting] of Object.entries(themeSettings)) {
    const others = setting.kind === 'choice' ? setting.options.map(({ value }) => value).filter((value) => value !== setting.default)
      : [setting.kind === 'color' ? '#123456' : setting.kind === 'number' ? setting.max : setting.kind === 'toggle' ? !setting.default : 'literata']
    for (const value of others) {
      const css = themeCss({ [name]: value })
      expect(css, name).not.toBe('')
      for (const [, property] of css.matchAll(/(--ws-[a-z-]+):/g)) expect(sheets, `${name}: ${property}`).toContain(`var(${property}`)
    }
  }
})

test('a sample has rules of its own', () => {
  const css = themeCss({ ink: '#222222', menuPlace: 'left', boxLine: 'thin' }, 'sample-x')
  const selectors = [...css.matchAll(/^([^@{}\n]+) \{/gm)].map(([, selector]) => selector!)
  expect(selectors.length).toBeGreaterThan(3)
  for (const selector of selectors) expect(selector).toMatch(/^\.ws-area\.sample-x/)
})
