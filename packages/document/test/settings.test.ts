import { describe, expect, test } from 'vitest'
import { checkSetting, removeForbiddenCharacters, type SettingDeclaration } from '../src/index.ts'

const accepts = (declaration: SettingDeclaration, values: unknown[]) => {
  for (const value of values) expect(checkSetting(declaration, value), String(value)).toBeNull()
}
const refuses = (declaration: SettingDeclaration, values: unknown[]) => {
  for (const value of values) expect(checkSetting(declaration, value), String(value)).toBeTypeOf('string')
}

describe('checkSetting', () => {
  test('color takes a palette name, a six-digit hex value or nothing', () => {
    const color: SettingDeclaration = { label: 'Color', kind: 'color', default: '' }
    accepts(color, ['', 'teal', '#12ab9F'])
    refuses(color, ['tealish', '#fff', 'red;}', 'url(x)', '#123456\n', 5, null])
  })

  test('length takes percent, rem or px within range', () => {
    const width: SettingDeclaration = { label: 'Width', kind: 'length', default: '' }
    accepts(width, ['', '1%', '40%', '100%', '12.5rem', '200px', '2000px'])
    refuses(width, ['0%', '101%', '-5px', '40', 'calc(1px)', '1e2px', '2001px', '101rem', '40%\n', 40])
  })

  test('text refuses line breaks, control characters and excess length', () => {
    const title: SettingDeclaration = { label: 'Title', kind: 'text', default: '', maxLength: 5 }
    accepts(title, ['', 'abcde', 'é"<>&'])
    refuses(title, ['abcdef', 'a\nb', 'a\tb', 'a\u0000', 'a\u2028b', 'a\uffff', 5])
  })

  test('required text and images cannot be blank', () => {
    refuses({ label: 'Title', kind: 'text', default: '', maxLength: 5, required: true }, ['', '  '])
    refuses({ label: 'File', kind: 'image', default: '', required: true }, [''])
  })

  test('number takes whole numbers within range', () => {
    const level: SettingDeclaration = { label: 'Level', kind: 'number', default: 2, min: 2, max: 6 }
    accepts(level, [2, 6])
    refuses(level, [1, 7, 2.5, Number.NaN, Infinity, '2'])
  })

  test('choice takes only its options', () => {
    const border: SettingDeclaration = { label: 'Border', kind: 'choice', default: 'none', options: ['none', 'thin'] }
    accepts(border, ['none', 'thin'])
    refuses(border, ['thick', '', 1])
  })

  test('toggle takes only true and false', () => {
    const open: SettingDeclaration = { label: 'Open', kind: 'toggle', default: false }
    accepts(open, [true, false])
    refuses(open, ['true', 1, ''])
  })

  test('image takes a plain file name', () => {
    const file: SettingDeclaration = { label: 'File', kind: 'image', default: '' }
    accepts(file, ['', 'map.png', 'Old map (2).jpg', '地図.webp'])
    refuses(file, ['a/b.png', 'a\\b.png', 'a\n.png', 'x'.repeat(201), 3])
  })

  test('the message names the setting', () => {
    expect(checkSetting({ label: 'Border color', kind: 'color', default: '' }, 'mauve')).toContain('Border color')
  })
})

test('forbidden characters can be removed', () => {
  expect(removeForbiddenCharacters('a\u0000b\u2028c\ufeff\n\td')).toBe('abc\n\td')
  expect(removeForbiddenCharacters('\ud83cx🎉\udf89')).toBe('x🎉')
  expect(removeForbiddenCharacters('👩‍👩‍👧 概要')).toBe('👩‍👩‍👧 概要')
})
