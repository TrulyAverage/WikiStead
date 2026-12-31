import { createTestDatabase } from '@wikistead/db/testing'
import * as fc from 'fast-check'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { indexOf, markWords, queryOf, wordsOf } from '../src/words.ts'

let database: Awaited<ReturnType<typeof createTestDatabase>>
beforeAll(async () => { database = await createTestDatabase({ bare: true }) })
afterAll(() => database.close())

const finds = async (text: string, search: string) => {
  const query = queryOf(search)
  if (query === null) return null
  const [row] = await database.db.execute<{ found: boolean }>(sql`select ${indexOf({ title: '', tags: [], text })}::text::tsvector @@ ${query}::text::tsquery as found`)
  return row!.found
}

test.each([
  ['Café au lait', ['cafe', 'au', 'lait']],
  ['Cafe\u0301', ['cafe']],
  ['ＷＩＫＩ ﬁrst', ['wiki', 'first']],
  ["O'Brien’s", ["o'brien's"]],
  ['first-steps', ['first', 'steps']],
  ['Straße, ΣΊΣΥΦΟΣ', ['straße', 'σίσυφος']],
  ['3.5 m² & C++', ['3.5', 'm2', 'c']],
  ['...  — !', []],
  ['', []],
])('splits %j', (text, words) => { expect(wordsOf(text)).toEqual(words) })

test('keeps the marks of scripts that need them', () => {
  expect(wordsOf('हिन्दी में')).toEqual(['हिन्दी', 'में'])
  expect(wordsOf('ภาษาไทยง่ายมาก').join('')).toBe('ภาษาไทยง่ายมาก'.normalize('NFKC'))
  expect(wordsOf('東京都に住んでいます').length).toBeGreaterThan(2)
  expect(wordsOf('が')).toEqual(['が'])
  expect(wordsOf('й')).toEqual(['й'])
})

test.each([
  ['Café Brontë', 'cafe', true], ['Cafe', 'CAFÉ', true], ["O'Brien's boat", 'O’Brien', true], ['first-steps', 'steps first', true], ['The first steps', 'first-steps', true],
  ['lighthouses', 'lighthouse', true], ['lighthouse', 'lighthouses', false], ['tides and boats', 'tides moon', false],
  ['東京都に住んでいます', '東京', true], ['اللغة العربية جميلة', 'العربية', true], ['हिन्दी में लिखो', 'हिन्दी', true], ['ภาษาไทยง่ายมาก', 'ภาษา', true],
])('%j and the search %j', async (text, search, found) => { expect(await finds(text, search)).toBe(found) })

test.each(['', '   ', '"', '\\', '&', '|', '!', ':*', '\0', '<->', "'", '()'])('%j is no search', (text) => { expect(queryOf(text)).toBeNull() })

test('nothing in a search is an operator', async () => {
  for (const text of ['tides & !boats', 'tides | nothing', "tides':*", 'tides\\ boats', '!tides', 'tides\0boats', 'tides <-> x']) expect(typeof await finds('tides boats', text)).toBe('boolean')
  expect(await finds('tides boats', '!tides')).toBe(true)
  expect(await finds('tides', 'tides | nothing')).toBe(false)
  expect(queryOf(Array.from({ length: 30 }, (_, index) => `w${index}`).join(' '))!.split('&')).toHaveLength(10)
})

test('the database takes every text and every search', async () => {
  const text = fc.string({ unit: fc.oneof(fc.constantFrom("'", '\\', ':', '*', '&', ' ', '\0', '\ud800', 'é', 'ß', 'क', '東', 'ก', '\u0301', '\u200d', 'ﷺ', '⑴', "a'b"), fc.string({ unit: 'binary', minLength: 1, maxLength: 1 }), fc.string({ minLength: 1, maxLength: 1 })), maxLength: 60 })
  await fc.assert(fc.asyncProperty(text, text, async (one, other) => {
    await finds(one, other)
    // Whatever was written can be found by searching for it.
    if (wordsOf(one).length <= 10 && queryOf(one) !== null) expect(await finds(one, one)).toBe(true)
  }), { numRuns: 400 })
})

test('a very long text or word fits', async () => {
  const fits = async (text: string) => database.db.execute(sql`select ${indexOf({ title: 'Long', tags: ['sea'], text })}::text::tsvector`)
  await fits(Array.from({ length: 300_000 }, (_, index) => `word${index}`).join(' '))
  await fits('x'.repeat(1_000_000))
  await fits('ভ'.repeat(5000))
  await fits('the '.repeat(100_000))
  expect(await finds('y'.repeat(900), 'y'.repeat(900))).toBe(true)
})

describe('matches', () => {
  test('are marked where they are', () => {
    expect(markWords('The Café, at the cafeteria.', 'cafe')).toEqual([
      { text: 'The ', match: false }, { text: 'Café', match: true }, { text: ', at the ', match: false }, { text: 'cafeteria', match: true }, { text: '.', match: false },
    ])
    expect(markWords('Nothing', 'cafe')).toEqual([{ text: 'Nothing', match: false }])
    expect(markWords('', 'cafe')).toEqual([])
  })

  test('decide which part of a text is shown', () => {
    const text = `${'far away '.repeat(100)}the lighthouse stands ${'on the rock '.repeat(100)}`
    const parts = markWords(text, 'lighthouse', 200)
    const shown = parts.map(({ text }) => text).join('')
    expect(shown.length).toBeLessThan(230)
    expect(shown).toMatch(/^…(far|away) .*the lighthouse stands .*…$/)
    expect(parts.filter(({ match }) => match)).toEqual([{ text: 'lighthouse', match: true }])
    expect(markWords('short text', 'nothing', 200)).toEqual([{ text: 'short text', match: false }])
    // Looking further would keep the server busy with one search of long texts.
    expect(markWords(`${'far away '.repeat(3000)}lighthouse`, 'lighthouse', 200)[0]!.text).toMatch(/^far away/)
    const pair = markWords(`${'😀'.repeat(300)} rock ${'😀'.repeat(300)}`, 'rock', 200).map(({ text }) => text).join('')
    expect(pair.isWellFormed()).toBe(true)
  })
})
