import { expect, test } from 'vitest'
import { readConfig } from '../src/lib/server/config.ts'

const valid = {
  BASE_URL: 'https://wikistead.example', DATABASE_URL: 'postgres://localhost/x', SMTP_URL: 'smtp://localhost', MAIL_FROM: 'WikiStead <wiki@wikistead.example>',
  BEHIND_PROXY: 'true', FILES_DIR: '/var/lib/wikistead',
}

test('reads settings and fills in the defaults', () => {
  expect(readConfig(valid)).toMatchObject({
    baseUrl: new URL('https://wikistead.example'), singleWiki: false, wikiLimit: 5, approveWikis: false, secure: true,
    files: { kind: 'disk', folder: '/var/lib/wikistead' }, uploadLimit: 10_000_000, wikiStorage: 1_024_000_000,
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

test('keeps files with an S3 service if a bucket is set', () => {
  const s3 = { ...valid, FILES_DIR: '', S3_BUCKET: 'wikis', S3_ENDPOINT: 'https://s3.example.com', S3_ACCESS_KEY: 'key', S3_SECRET_KEY: 'secret' }
  expect(readConfig(s3).files).toEqual({ kind: 's3', endpoint: new URL('https://s3.example.com'), bucket: 'wikis', region: 'us-east-1', accessKey: 'key', secretKey: 'secret', prefix: '' })
  expect(readConfig({ ...s3, S3_REGION: 'eu-north-1', S3_PREFIX: 'wikistead/' }).files).toMatchObject({ region: 'eu-north-1', prefix: 'wikistead/' })
  for (const name of ['S3_ENDPOINT', 'S3_ACCESS_KEY', 'S3_SECRET_KEY']) expect(() => readConfig({ ...s3, [name]: '' }), name).toThrow(new RegExp(name))
  expect(() => readConfig({ ...s3, S3_ENDPOINT: 's3.example.com' })).toThrow(/S3_ENDPOINT/)
  expect(() => readConfig({ ...s3, S3_PREFIX: '../x y' })).toThrow(/S3_PREFIX/)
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

test('links for the bottom of every screen are optional', () => {
  expect(readConfig(valid)).toMatchObject({ termsUrl: null, privacyUrl: null, contactUrl: null, statusPort: null })
  const links = { TERMS_URL: 'https://wikistead.example/terms', PRIVACY_URL: 'https://wikistead.example/privacy', CONTACT_URL: 'mailto:help@wikistead.example', STATUS_PORT: '3001' }
  expect(readConfig({ ...valid, ...links })).toMatchObject({ termsUrl: links.TERMS_URL, privacyUrl: links.PRIVACY_URL, contactUrl: links.CONTACT_URL, statusPort: 3001 })
  for (const [name, value] of [['TERMS_URL', 'terms'], ['PRIVACY_URL', 'javascript:alert(1)'], ['CONTACT_URL', 'help@wikistead.example'], ['TERMS_URL', 'mailto:help@wikistead.example'], ['STATUS_PORT', 'x'], ['STATUS_PORT', '70000']]) {
    expect(() => readConfig({ ...valid, [name!]: value }), `${name} ${value}`).toThrow(new RegExp(name!))
  }
})
