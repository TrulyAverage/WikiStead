import { once } from 'node:events'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, expect, test } from 'vitest'
import { createStatus, type StatusOptions } from '../src/lib/server/status.ts'

const open: ReturnType<typeof createStatus>[] = []
afterEach(() => { for (const server of open.splice(0)) server.close() })

async function start(more: Partial<StatusOptions> = {}) {
  const asked: string[] = []
  const server = createStatus({
    baseUrl: new URL('https://wikis.example'), singleWiki: false, healthy: async () => true,
    wikiExists: async (address) => { asked.push(address); return address === 'harbour' }, ...more,
  }).listen(0, '127.0.0.1')
  open.push(server)
  await once(server, 'listening')
  const get = async (path: string, method = 'GET') => {
    const [response] = await once(request({ host: '127.0.0.1', port: (server.address() as AddressInfo).port, path, method }).end(), 'response')
    response.resume()
    return response.statusCode as number
  }
  return { get, asked, allows: async (name: string) => (await get(`/name?domain=${encodeURIComponent(name)}`)) === 200 }
}

test('certificates are for the main domain, images and wikis that exist', async () => {
  const { allows, asked } = await start()
  for (const name of ['wikis.example', 'files.wikis.example', 'harbour.wikis.example', 'Harbour.WIKIS.example']) expect(await allows(name), name).toBe(true)
  for (const name of [
    'never.wikis.example', 'www.wikis.example', 'a.harbour.wikis.example', 'harbour.files.wikis.example', 'harbour.wikis.example.', 'wikis.example.', '.wikis.example', 'harbour.other.example',
    'harbourwikis.example', 'wikis.example.evil.test', 'example', '', '127.0.0.1', 'harbour.wikis.example:443', 'harbour/../x.wikis.example', 'x'.repeat(300), '\0.wikis.example',
  ]) expect(await allows(name), name).toBe(false)
  expect(new Set(asked)).toEqual(new Set(['harbour', 'never', 'www']))
})

test('an installation with a single wiki has one name', async () => {
  const { allows, asked } = await start({ singleWiki: true })
  expect(await allows('wikis.example')).toBe(true)
  for (const name of ['files.wikis.example', 'harbour.wikis.example']) expect(await allows(name)).toBe(false)
  expect(asked).toEqual([])
})

test('a port in the address of the website does not matter', async () => {
  const { allows } = await start({ baseUrl: new URL('https://wikis.example:8443') })
  expect(await allows('harbour.wikis.example')).toBe(true)
})

test('health depends on the database', async () => {
  expect(await (await start()).get('/health')).toBe(200)
  expect(await (await start({ healthy: async () => false })).get('/health')).toBe(503)
  expect(await (await start({ healthy: async () => { throw new Error('gone') } })).get('/health')).toBe(503)
  const before = Date.now()
  expect(await (await start({ healthy: () => new Promise(() => {}), patience: 100 })).get('/health')).toBe(503)
  expect(Date.now() - before).toBeLessThan(1500)
})

test('there is nothing else, and trouble does not end the server', async () => {
  const { get } = await start({ wikiExists: async () => { throw new Error('gone') } })
  for (const path of ['/', '/names', '/health/x', '//', '/name/']) expect(await get(path), path).toBe(404)
  expect(await get('/name')).toBe(404)
  expect(await get('/health', 'POST')).toBe(404)
  // No certificate while nobody can know whether the wiki exists.
  expect(await get('/name?domain=harbour.wikis.example')).toBe(503)
  expect(await get('/health')).toBe(200)
})
