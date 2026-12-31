import * as fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { checkTags, formatPageName, parsePageName, suggestPageName } from '../src/page-names.ts'
import { problem } from './setup.ts'

const parsed = (text: string) => {
  const page = parsePageName(text)
  return page && formatPageName(page)
}

describe('addresses of pages', () => {
  test('different spellings lead to the same page', () => {
    for (const text of ['Guide:First steps', 'guide:first_steps', 'GUIDE:first--steps', ' guide : first - steps ', 'guide:-first-steps-']) {
      expect(parsePageName(text), text).toEqual({ category: 'guide', name: 'first-steps' })
    }
    expect(parsePageName('Home')).toEqual({ category: '', name: 'home' })
  })

  test('composed and decomposed accents are the same', () => {
    expect(parsed('caf\u00e9')).toBe('caf\u00e9')
    expect(parsed('cafe\u0301')).toBe('caf\u00e9')
    expect(parsed('CAFE\u0301')).toBe('caf\u00e9')
    expect(parsed('cafe\u200d\u0301')).toBe('caf\u00e9')
  })

  test('every script works', () => {
    for (const text of ['الصفحة-الرئيسية', 'メインページ', 'मुख्य-पृष्ठ', '指南:第一步', 'řeka']) expect(parsed(text), text).toBe(text)
  })

  test('anything else is no address', () => {
    for (const text of ['', ' ', '-', ':', 'a:b:c', ':a', 'a:', 'a/b', '..', 'icon.svg', '🌊', 'a\u0000b', 'a\u202eb', '\u0301a', 'a\ud800', 'a'.repeat(101), `${'c'.repeat(51)}:a`]) {
      expect(parsePageName(text), JSON.stringify(text)).toBeNull()
    }
    expect(parsePageName(`${'c'.repeat(50)}:${'a'.repeat(100)}`)).not.toBeNull()
  })

  test('an address stays the same when read again', async () => {
    await fc.assert(fc.property(fc.string({ unit: 'binary', maxLength: 30 }), (text) => {
      const once = parsed(text)
      if (once !== null) expect(parsed(once)).toBe(once)
    }), { numRuns: 3000 })
  })

  test('suggestions are always valid', async () => {
    expect(suggestPageName('First steps, for everyone!')).toBe('first-steps-for-everyone')
    expect(suggestPageName('Re:Zero')).toBe('re-zero')
    expect(suggestPageName('!?')).toBe('page')
    await fc.assert(fc.property(fc.oneof(fc.string({ unit: 'binary', maxLength: 150 }), fc.string({ unit: 'grapheme', maxLength: 150 })), (title) => {
      const suggestion = suggestPageName(title)
      expect(parsed(suggestion)).toBe(suggestion)
    }), { numRuns: 3000 })
  })
})

describe('tags', () => {
  test('are separated by commas and follow the rules of names', () => {
    expect(checkTags('Sea creatures, harbour ,, sea_creatures, Ñandú')).toEqual(['harbour', 'sea-creatures', 'ñandú'])
    expect(checkTags('')).toEqual([])
  })

  test('wrong ones are named', () => {
    expect(() => checkTags('fine, a:b')).toThrow(problem('invalid', { field: 'tags', message: '"a:b" cannot be a tag. Use letters, digits and hyphens.' }))
    expect(() => checkTags('x'.repeat(51))).toThrow(problem('invalid', { field: 'tags' }))
    expect(() => checkTags(Array.from({ length: 31 }, (_, index) => `t${index}`).join())).toThrow(problem('invalid', { field: 'tags' }))
  })
})
