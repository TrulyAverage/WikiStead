import * as fc from 'fast-check'
import { FONTS, themeSettings, type ThemeValues } from '../src/index.ts'

const color = fc.integer({ min: 0, max: 0xffffff }).map((value) => `#${value.toString(16).padStart(6, '0')}`)

/** Names of images, also with characters that mean something in CSS. */
const image = fc.oneof(fc.constantFrom('pier.png', 'Old pier (1).png', `a"b'c)};.png`), fc.string({ unit: 'grapheme', minLength: 1, maxLength: 40 }))
  .filter((name) => name.trim() === name && !['', '.', '..'].includes(name) && name.isWellFormed() && !/[/\\\p{Cc}]/u.test(name))

/** Any valid theme, with some settings left out. */
export const anyTheme: fc.Arbitrary<ThemeValues> = fc.record(Object.fromEntries(Object.entries(themeSettings).map(([name, setting]) => {
  switch (setting.kind) {
    case 'color': return [name, color]
    case 'number': return [name, fc.integer({ min: setting.min, max: setting.max })]
    case 'choice': return [name, fc.constantFrom(...setting.options.map(({ value }) => value))]
    case 'toggle': return [name, fc.boolean()]
    case 'image': return [name, image]
    case 'font': return [name, fc.constantFrom(...Object.keys(FONTS))]
  }
})), { requiredKeys: [] }) as fc.Arbitrary<ThemeValues>
