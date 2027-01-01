import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { fontFaces, fontFile } from '../src/font-files.ts'
import { FONTS, type Font, type FontName, fontsOf } from '../src/index.ts'

const fonts = Object.entries(FONTS) as [FontName, Font][]

const covers = (css: string, code: number) => [...css.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/g)]
  .some(([, from, to = from]) => code >= Number.parseInt(from!, 16) && code <= Number.parseInt(to!, 16))

test('a theme only loads the fonts it uses', () => {
  expect(fontsOf({})).toEqual([])
  expect(fontsOf({ bodyFont: 'system-serif' })).toEqual([])
  expect(fontsOf({ bodyFont: 'literata', headingFont: 'handjet' })).toEqual(['literata', 'handjet'])
  expect(fontsOf({ bodyFont: 'literata', headingFont: 'literata' })).toEqual(['literata'])
})

test('every font has its files, under the name the CSS uses', () => {
  for (const [name, font] of fonts) {
    const css = fontFaces(name)
    if (!font.source) {
      expect(css).toBe('')
      continue
    }
    expect(font.family).toContain(`'WS ${font.label}'`)
    expect(css).toContain(`font-family: 'WS ${font.label}';`)
    for (const letter of 'Aé') expect(covers(css, letter.codePointAt(0)!), `${name} ${letter}`).toBe(true)
    expect(css).not.toContain('/*')
    const urls = [...css.matchAll(/url\(([^)]*)\)/g)].map(([, url]) => url!)
    expect(urls.length).toBeGreaterThan(0)
    for (const url of urls) {
      expect(url).toMatch(/^\/-\/fonts\/[a-z0-9-]+\.woff2$/)
      expect(existsSync(fontFile(url.slice('/-/fonts/'.length))!), url).toBe(true)
    }
  }
})

test('only files of these fonts are found', () => {
  for (const name of ['../package.json', 'package.json', 'constructor', '', 'archivo-latin-wght-normal.woff2/..']) expect(fontFile(name)).toBeNull()
})

test('every font may be passed on, and is named with its license', () => {
  const list = readFileSync(join(import.meta.dirname, '../../../THIRD-PARTY.md'), 'utf8')
  for (const [name, { label, source }] of fonts) {
    if (!source) continue
    const folder = join(import.meta.dirname, '../node_modules/@fontsource-variable', source.name)
    expect(JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')).license, name).toBe('OFL-1.1')
    expect(list).toContain(label)
  }
})
