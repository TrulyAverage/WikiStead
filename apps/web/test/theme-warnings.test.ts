import { hardToRead, onImage, themeSettings } from '@wikistead/theme'
import * as fc from 'fast-check'
import { expect, test } from 'vitest'
import { anyTheme } from '../../../packages/theme/test/any-theme.ts'
import { followed } from '../src/lib/theme/values.ts'
import { fixWarning, NO_COLOR, warningsOf } from '../src/lib/theme/warnings.ts'

const words = (values: Parameters<typeof warningsOf>[0], images = {}) => warningsOf(values, images).map(({ words }) => words)

test('everything that is hard to read has words', async () => {
  await fc.assert(fc.property(anyTheme, (values) => {
    const warnings = warningsOf(values, {})
    const covered = new Set(warnings.map(({ setting }) => setting))
    for (const { text } of hardToRead(values)) {
      const follows = followed(text)
      const unknown = onImage(values).some((part) => text === `${part}Ink`)
      expect(covered.has(text) || unknown || (values[text] === undefined && covered.has(follows!)), text).toBe(true)
    }
    for (const { setting, words } of warnings) {
      expect(themeSettings[setting]).toBeDefined()
      expect(words).toMatch(/^[A-Z“][^.]+\.( No single color can be read everywhere it is used\. Change one of the backgrounds\.)?$/)
      expect(words).not.toMatch(/undefined|Ink|Paper/)
    }
  }), { numRuns: 500 })
}, 60_000)

test('places with the same color of text share a warning', () => {
  expect(words({})).toEqual([])
  expect(words({ softInk: '#c0c0c0' })).toEqual(['Soft text is hard to read on the page and on boxes of every color.'])
  expect(words({ codePaper: '#555555' })).toEqual([
    `Text is hard to read on code. ${NO_COLOR}`, `Links are hard to read on code. ${NO_COLOR}`, `Links to missing pages are hard to read on code. ${NO_COLOR}`,
  ])
  expect(words({ red: '#ffeeee' })).toEqual(['Lines in red are hard to see on the page.'])
  // Headings have the color of text, so they need no warning of their own.
  expect(words({ ink: '#dddddd' }).filter((text) => text.startsWith('Headings'))).toEqual([])
  expect(words({ headingInk: '#dddddd' })[0]).toMatch(/^Headings are hard to read on the page/)
})

test('a warning can be settled with one button', () => {
  const pale = { softInk: '#c0c0c0' }
  const [warning] = warningsOf(pale, {})
  expect(warning).toMatchObject({ setting: 'softInk', part: 'colors', fix: expect.stringMatching(/^#[0-9a-f]{6}$/) })
  const fixed = fixWarning(pale, 'softInk')
  expect(fixed).toEqual({ softInk: warning!.fix })
  expect(warningsOf(fixed, {})).toEqual([])

  const open = { headerSurface: false, menuSurface: false, backdropImage: 'sea.png' }
  expect(words(open)).toEqual(['Nobody can tell whether the name can be read on this image.', 'Nobody can tell whether the menu can be read on this image.'])
  expect(warningsOf(fixWarning(fixWarning(open, 'headerSurface'), 'menuSurface'), {})).toEqual([])
  expect(fixWarning(pale, 'bodySize')).toEqual(pale)
})

test('images that are not there for everyone are named', () => {
  const values = { logo: 'mark.png', bannerImage: 'sea.png' }
  expect(words(values, { 'mark.png': 'missing', 'sea.png': 'limited' })).toEqual(['Some readers of this wiki cannot see this image.', 'There is no image with this name any more.'])
  expect(warningsOf(values, { 'mark.png': 'missing' })).toMatchObject([{ setting: 'logo', label: 'Logo', part: 'header', fix: null }])
})

test('images in the CSS of a theme take part', () => {
  expect(warningsOf({}, { 'sea.png': 'missing', 'dock.png': 'limited', 'sky.png': 'ok' }, ['sea.png', 'dock.png', 'sky.png', 'new.png'])).toEqual([
    { setting: 'css', label: 'CSS', part: null, fix: null, words: 'There is no image with the name “sea.png” any more.' },
    { setting: 'css', label: 'CSS', part: null, fix: null, words: 'Some readers of this wiki cannot see “dock.png”.' },
  ])
})
