import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { contrast, hardToRead, mix, onImage } from '../src/index.ts'
import { anyTheme } from './any-theme.ts'

test('the defaults are easy to read', () => {
  expect(hardToRead({})).toEqual([])
})

test('pale text is found, with the closest color that can be read', () => {
  const pair = hardToRead({ ink: '#999999' }).find(({ text, behind }) => text === 'ink' && behind === 'paper')!
  expect(pair).toMatchObject({ needed: 4.5, behindColor: '#ffffff' })
  expect(pair.ratio).toBeCloseTo(2.85, 1)
  expect(contrast(pair.closest, '#ffffff')).toBeGreaterThanOrEqual(4.5)
  expect(contrast(pair.closest, '#ffffff')).toBeLessThan(5)
})

test('text on tinted boxes, code and bars is measured against what is behind it', () => {
  expect(mix('#000000', '#ffffff', 9)).toBe('#e8e8e8')
  const behind = hardToRead({ ink: '#767676', softInk: '#575e64' }).filter(({ text }) => text === 'ink').map((pair) => pair.behind)
  expect(behind).toContain('codePaper')
  expect(behind).toContain('blue')
  expect(behind).not.toContain('paper')
})

test('colors that follow others are measured as what they become', () => {
  const pairs = hardToRead({ ink: '#e8e8e8', paper: '#10181c', softInk: '#b0b8bc', link: '#8cc4ff', missing: '#ff9a8a', codePaper: '#1c262b', backdrop: '#0a0f12',
    red: '#ff8a80', orange: '#ffb070', yellow: '#e8c95a', green: '#8fd08c', teal: '#6ccdd0', blue: '#8ab8f0', purple: '#c5a2ea', pink: '#f29ac4', gray: '#a8b2ba' })
  expect(pairs).toEqual([])
})

test('the closest color can always be read', async () => {
  await fc.assert(fc.property(anyTheme, (values) => {
    for (const { closest, behindColor, needed } of hardToRead(values)) expect(contrast(closest, behindColor)).toBeGreaterThanOrEqual(needed)
  }))
})

test('text directly on an image is found', () => {
  expect(onImage({})).toEqual([])
  expect(onImage({ bannerImage: 'pier.png' })).toEqual([])
  expect(onImage({ headerSurface: false, menuSurface: false })).toEqual([])
  expect(onImage({ bannerImage: 'pier.png', headerSurface: false })).toEqual(['header'])
  // Beside the name, the menu stands on the banner too.
  expect(onImage({ bannerImage: 'pier.png', menuSurface: false })).toEqual(['menu'])
  expect(onImage({ bannerImage: 'pier.png', menuSurface: false, menuPlace: 'top' })).toEqual([])
  expect(onImage({ backdropImage: 'sky.png', headerSurface: false, menuSurface: false })).toEqual(['header', 'menu'])
  expect(onImage({ backdropImage: 'sky.png', menuSurface: false, menuPlace: 'hidden' })).toEqual([])
  // A logo instead of the name leaves no text.
  expect(onImage({ bannerImage: 'pier.png', headerSurface: false, logo: 'logo.png', logoPlace: 'instead' })).toEqual([])
  expect(onImage({ bannerImage: 'pier.png', headerSurface: false, logo: 'logo.png', logoPlace: 'instead', showDescription: true })).toEqual(['header'])
})
