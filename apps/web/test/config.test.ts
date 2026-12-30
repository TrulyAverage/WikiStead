import { expect, test } from 'vitest'
import { readConfig } from '../src/lib/server/config.ts'

const valid = {
  BASE_URL: 'https://wikistead.example', DATABASE_URL: 'postgres://localhost/x', SMTP_URL: 'smtp://localhost', MAIL_FROM: 'WikiStead <wiki@wikistead.example>',
}

test('reads settings and fills in the defaults', () => {
  expect(readConfig(valid)).toMatchObject({
    baseUrl: new URL('https://wikistead.example'), singleWiki: false, wikiLimit: 5, approveWikis: false, secure: true,
  })
  expect(readConfig({ ...valid, SINGLE_WIKI: 'true', WIKI_LIMIT: '2', APPROVE_WIKIS: 'true' })).toMatchObject({ singleWiki: true, wikiLimit: 2, approveWikis: true })
})

test('names every wrong setting at once', () => {
  expect(() => readConfig({ WIKI_LIMIT: 'many', SINGLE_WIKI: 'maybe' }))
    .toThrow(/BASE_URL[\s\S]*DATABASE_URL[\s\S]*SMTP_URL[\s\S]*MAIL_FROM[\s\S]*SINGLE_WIKI[\s\S]*WIKI_LIMIT/)
})

test('allows plain http only on this machine', () => {
  for (const url of ['http://localhost:5173', 'http://wikistead.localhost']) expect(readConfig({ ...valid, BASE_URL: url }).secure).toBe(false)
  for (const url of ['http://wikistead.example', 'http://localhost.example', 'http://127.0.0.1', 'ftp://localhost', 'https://wikistead.example/wiki', 'https://a:b@wikistead.example']) {
    expect(() => readConfig({ ...valid, BASE_URL: url }), url).toThrow(/BASE_URL/)
  }
})
