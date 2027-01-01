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

test('no theme can break out of its rules', async () => {
  const allowed = /^[\w\s#.,:;%()'"{}@>*+/=!~\[\]-]*$/
  await fc.assert(fc.property(anyTheme, (values) => {
    const checked = checkTheme(values)
    const css = themeCss(checked.ok ? checked.values : {})
    const rest = css.replace(/url\("\/-\/theme\/image\/[\w.~!*'()%-]+"\)/g, 'none')
    expect(rest).toMatch(allowed)
    expect(rest).not.toMatch(/undefined|NaN|url\(|\/\*|;;/)
    let depth = 0
    for (const character of rest) {
      if (character === '{') depth++
      if (character === '}') depth--
      expect(depth).toBeGreaterThanOrEqual(0)
    }
    expect(depth).toBe(0)
  }), { numRuns: 2000 })
})

test('every setting changes the CSS, and every property it sets is used', () => {
  const images = { backdropImage: 'sky.png', bannerImage: 'pier.png', logo: 'logo.png' }
  for (const [name, setting] of Object.entries(themeSettings)) {
    const others = setting.kind === 'choice' ? setting.options.map(({ value }) => value).filter((value) => value !== setting.default)
      : [setting.kind === 'color' ? '#123456' : setting.kind === 'number' ? setting.max : setting.kind === 'toggle' ? !setting.default : setting.kind === 'image' ? 'other.png' : 'literata']
    for (const value of others) {
      // The page brings the logo, and leaves out the name.
      if (value === 'instead' || name === 'logo') continue
      const css = themeCss({ ...images, [name]: value })
      expect(css, name).not.toBe(themeCss(images))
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

test('images come from an address of the wiki', () => {
  const css = themeCss({ bannerImage: `Old "pier" (1).png`, backdropImage: 'sky.png' })
  expect(css).toContain('url("/-/theme/image/Old%20%22pier%22%20(1).png")')
  expect(css).toContain('--ws-backdrop-image: url("/-/theme/image/sky.png") 0 0 repeat;')
  expect(themeCss({ backdropImage: 'sky.png', backdropRepeat: 'cover' })).toContain('center / cover no-repeat fixed')
})

test('settings for images do nothing without an image', () => {
  expect(themeCss({ backdropRepeat: 'cover', bannerPlace: 'top', headerSurface: false, menuSurface: false, logoSize: 90, logoPlace: 'above' })).toBe('')
})
