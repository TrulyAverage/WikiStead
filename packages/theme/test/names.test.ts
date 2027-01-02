import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { CLASSES, compileCss, CUSTOM_PROPERTIES, EXAMPLES, isStable, isStableProperty, type ThemeName } from '../src/index.ts'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const sheets = [read('../src/area.css'), read('../../render/src/base.css'), read('../src/css.ts')].join('\n').replace(/\/\*[^]*?\*\//g, '')

test('every class in the style sheets is either in the list or marked as internal', () => {
  const classes = [...new Set(sheets.match(/(?<=\.)ws-[a-z][\w-]*/g))].filter((name) => !sheets.includes(`'./${name}`))
  expect(classes.length).toBeGreaterThan(40)
  expect(classes.filter((name) => isStable(name) === null)).toEqual([])
  for (const name of CLASSES.flatMap(({ classes }) => classes.flatMap(({ names }) => names))) expect(isStable(name), name).toBe(true)
  expect([isStable('ws-v1'), isStable('ws-v12'), isStable('ws-nothing')]).toEqual([false, false, null])
})

test('every custom property that pages use is in the list or marked as internal', () => {
  const INTERNAL = ['--ws-backdrop-image', '--ws-canvas-space', '--ws-home-description', '--ws-logo-place', '--ws-logo-width', '--ws-neutral']
  const used = [...new Set(sheets.match(/--ws-[a-z][\w-]*(?<!-)(?![-$])\b/g))]
  expect(used.filter((name) => !isStableProperty(name)).sort()).toEqual(INTERNAL)
  for (const { names, about } of CUSTOM_PROPERTIES) {
    expect(about, names[0]).not.toMatch(/setting $/)
    expect(used, names[0]).toContain(names[0])
  }
  expect(isStableProperty('--mine')).toBe(true)
})

test('examples can be published as they are', () => {
  for (const { title, css } of EXAMPLES) {
    expect(compileCss(css).problems, title).toEqual([])
    for (const [name] of css.matchAll(/(?<=\.)ws-[a-z]+(-[a-z]+)*/g)) expect(isStable(name), name).toBe(true)
    for (const [name] of css.matchAll(/--ws-[a-z-]+/g)) expect(isStableProperty(name), name).toBe(true)
  }
})

test('the document has the same names and examples', () => {
  const text = read('../../../docs/theme-css.md')
  const row = ({ names, about }: ThemeName, dot: string) => `| ${names.map((name) => `\`${dot}${name}\``).join(', ')} | ${about} |`
  const expected = [...CLASSES.flatMap(({ classes }) => classes.map((name) => row(name, '.'))), ...CUSTOM_PROPERTIES.map((name) => row(name, ''))]
  expect(text.split('\n').filter((line) => line.startsWith('| `'))).toEqual(expected)
  for (const { title } of CLASSES) expect(text).toContain(`### ${title}\n`)
  const shown = [...text.matchAll(/```css\n([^]*?)\n```/g)].map(([, css]) => css)
  expect(shown).toEqual(expect.arrayContaining(EXAMPLES.map(({ css }) => css)))
  for (const { title, about } of EXAMPLES) expect(text).toContain(`### ${title}\n\n${about}\n`)
  for (const css of shown) expect(compileCss(css!).problems, css).toEqual([])
})

test('the classes of own elements are stable, apart from the frame around them', () => {
  expect(isStable('ws-own')).toBe(true)
  expect(isStable('ws-own-character-card')).toBe(true)
  expect(isStable('ws-notice')).toBe(true)
  expect(isStable('ws-in-character-card')).toBe(false)
})
