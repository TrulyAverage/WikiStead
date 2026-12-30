import { expect, test } from 'vitest'
import { readConfig } from '../src/lib/server/config.ts'

const valid = {
  BASE_URL: 'https://wikistead.example', DATABASE_URL: 'postgres://localhost/x', SMTP_URL: 'smtp://localhost', MAIL_FROM: 'WikiStead <wiki@wikistead.example>',
  BEHIND_PROXY: 'true', FILES_DIR: '/var/lib/wikistead',
}

test('reads settings and fills in the defaults', () => {
  expect(readConfig(valid)).toMatchObject({
    baseUrl: new URL('https://wikistead.example'), singleWiki: false, wikiLimit: 5, approveWikis: false, secure: true,
    filesDir: '/var/lib/wikistead', uploadLimit: 10_000_000, wikiStorage: 1_024_000_000,
  })
  expect(readConfig({ ...valid, SINGLE_WIKI: 'true', WIKI_LIMIT: '2', APPROVE_WIKIS: 'true' })).toMatchObject({ singleWiki: true, wikiLimit: 2, approveWikis: true })
})

test('names every wrong setting at once', () => {
  expect(() => readConfig({ WIKI_LIMIT: 'many', SINGLE_WIKI: 'maybe' }))
    .toThrow(/BASE_URL[\s\S]*DATABASE_URL[\s\S]*SMTP_URL[\s\S]*MAIL_FROM[\s\S]*SINGLE_WIKI[\s\S]*WIKI_LIMIT/)
})

test('reads the limits for images', () => {
  expect(readConfig({ ...valid, UPLOAD_LIMIT_MB: '3', WIKI_STORAGE_MB: '50' })).toMatchObject({ uploadLimit: 3_000_000, wikiStorage: 50_000_000 })
  for (const wrong of ['0', '-1', 'many', '101']) expect(() => readConfig({ ...valid, UPLOAD_LIMIT_MB: wrong }), wrong).toThrow(/UPLOAD_LIMIT_MB/)
  const { FILES_DIR, ...without } = valid
  expect(() => readConfig(without)).toThrow(/FILES_DIR/)
})

test('allows plain http only on this machine', () => {
  for (const url of ['http://localhost:5173', 'http://wikistead.localhost']) expect(readConfig({ ...valid, BASE_URL: url }).secure).toBe(false)
  for (const url of ['http://wikistead.example', 'http://localhost.example', 'http://127.0.0.1', 'ftp://localhost', 'https://wikistead.example/wiki', 'https://a:b@wikistead.example']) {
    expect(() => readConfig({ ...valid, BASE_URL: url }), url).toThrow(/BASE_URL/)
  }
})

test('asks how the server is reached when people connect over https', () => {
  const { BEHIND_PROXY, ...unclear } = valid
  expect(() => readConfig(unclear)).toThrow(/BEHIND_PROXY/)
  expect(() => readConfig({ ...unclear, BASE_URL: 'http://localhost' })).not.toThrow()
})
