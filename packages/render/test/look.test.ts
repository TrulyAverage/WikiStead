import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { coreRegistry, PALETTE } from '@wikistead/document'
import { expect, test } from 'vitest'
import { contrast, themeSettings } from '@wikistead/theme'
import { colorWarning, elementLook } from '../src/index.ts'

const css = readFileSync(join(import.meta.dirname, '../src/base.css'), 'utf8')

test('the look of an element is its classes and its own sizes and colors', () => {
  expect(elementLook({ type: 'box', settings: { color: '#AABBCC', border: 'thin', width: '40%' } }, coreRegistry))
    .toEqual(['ws-box', 'ws-styled', 'ws-tinted', { property: '--ws-accent', value: '#aabbcc' }, 'ws-border-thin', 'ws-spacing-medium', 'ws-align-left', 'ws-phone-stack', { property: 'width', value: '40%' }])
  expect(elementLook({ type: 'column', settings: { width: '20rem' } }, coreRegistry)).toEqual(['ws-column', 'ws-fixed', { property: 'width', value: '20rem' }])
  expect(elementLook({ type: 'column' }, coreRegistry)).toEqual(['ws-column'])
  expect(elementLook({ type: 'image', settings: { file: 'a.png' } }, coreRegistry, 60).slice(-2)).toEqual(['ws-natural', { property: 'width', value: '60px' }])
  expect(elementLook({ type: 'image', settings: { file: 'a.png', width: '50%' } }, coreRegistry, 60)).not.toContain('ws-natural')
  expect(elementLook({ type: 'paragraph' }, coreRegistry)).toEqual([])
})

test('every named color is visible as a line', () => {
  for (const name of PALETTE) {
    const color = new RegExp(`\\.ws-color-${name} \\{ --ws-accent: var\\(--ws-color-${name}, (#[0-9a-f]{6})\\)`).exec(css)?.[1]
    expect(contrast(color!, '#ffffff'), name).toBeGreaterThanOrEqual(3)
    expect(themeSettings[name]?.default, name).toBe(color)
  }
})

test('colors that draw a pale line are pointed out', () => {
  const warning = 'This color is hard to see as a line on the page. Choose a darker one.'
  expect(colorWarning('box', { color: '#fff2a0', border: 'thin' })).toBe(warning)
  expect(colorWarning('tabs', { color: '#FFF2A0' })).toBe(warning)
  expect(colorWarning('box', { color: '#fff2a0' })).toBeNull()
  expect(colorWarning('box', { color: '#fff2a0', border: 'none' })).toBeNull()
  expect(colorWarning('box', { color: '#767676', border: 'thick' })).toBeNull()
  expect(colorWarning('box', { color: 'yellow', border: 'thick' })).toBeNull()
  expect(colorWarning('box', { border: 'thick' })).toBeNull()
})

test('whether a line can be seen depends on the color of the page', () => {
  expect(colorWarning('box', { color: '#fff2a0', border: 'thin' }, '#10181c')).toBeNull()
  expect(colorWarning('box', { color: '#0b1f5c', border: 'thin' }, '#10181c')).toBe('This color is hard to see as a line on the page. Choose a lighter one.')
})
