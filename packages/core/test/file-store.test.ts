import { mkdtemp, open, rm, statfs, writeFile } from 'node:fs/promises'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { text } from 'node:stream/consumers'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { type FileStore, openStore } from '../src/file-store.ts'
import { s3Store } from '../src/s3-store.ts'
import { s3ForTests } from './s3.ts'

let folder: string
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wikistead-store-'))
})
afterAll(() => rm(folder, { recursive: true }))

const kinds: [string, () => Promise<FileStore>][] = [['the local disk', async () => openStore({ kind: 'disk', folder: join(folder, 'files') })]]
if (s3ForTests) kinds.push(['an S3 service', async () => openStore(await s3ForTests!())])
else console.warn('TEST_S3_ENDPOINT is not set, so nothing is tested with an S3 service.')

describe.each(kinds)('files on %s', (_, make) => {
  let store: FileStore
  beforeAll(async () => { store = await make() })

  test('can be written, read in part, replaced and removed', async () => {
    const path = '8a0c/5f-1.2_page/x-page'
    expect(await store.size(path)).toBeNull()
    await store.write(path, Buffer.from('hello world'))
    expect(await text(await store.read(path))).toBe('hello world')
    expect(await text(await store.read(path, { start: 6, end: 8 }))).toBe('wor')
    expect(await store.size(path)).toBe(11)
    await store.write(path, Buffer.from('again'))
    expect(await text(await store.read(path))).toBe('again')
    await store.remove(path)
    await store.remove(path)
    expect(await store.size(path)).toBeNull()
    await expect(store.read(path)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  test('can be copied from a large file without taking up its size in memory', async () => {
    const source = join(folder, 'large')
    const file = await open(source, 'w')
    for (let part = 0; part < 150; part++) await file.write(Buffer.alloc(1_000_000, part))
    await file.close()
    let most = 0
    const before = process.memoryUsage.rss()
    const watch = setInterval(() => { most = Math.max(most, process.memoryUsage.rss() - before) }, 5)
    await store.writeFile('large', source)
    clearInterval(watch)
    expect(most).toBeLessThan(100_000_000)
    expect(await store.size('large')).toBe(150_000_000)
    const edge = await (await store.read('large', { start: 63_999_999, end: 64_000_000 })).toArray()
    expect([...Buffer.concat(edge)]).toEqual([63, 64])
    await writeFile(source, '')
    await store.writeFile('empty', source)
    expect(await store.size('empty')).toBe(0)
    await Promise.all([store.remove('large'), store.remove('empty')])
  })

  test('can be checked', () => store.check())
})

test('a folder knows how much still fits into it, and a service does not', async () => {
  const folder = join(await mkdtemp(join(tmpdir(), 'wikistead-free-')), 'not', 'there', 'yet')
  const { bavail, bsize } = await statfs(tmpdir())
  const free = await openStore({ kind: 'disk', folder }).free()
  expect(Math.abs(free! - bavail * bsize)).toBeLessThan(1e9)
  expect(await openStore({ kind: 's3', endpoint: new URL('http://127.0.0.1:1'), bucket: 'b', region: 'r', accessKey: 'a', secretKey: 's', prefix: '' }).free()).toBeNull()
})

test('a folder that cannot be written is found out', async () => {
  await writeFile(join(folder, 'taken'), '')
  await expect(openStore({ kind: 'disk', folder: join(folder, 'taken') }).check()).rejects.toThrow(/FILES_DIR/)
})

test.runIf(s3ForTests)('settings for S3 that are wrong are named', async () => {
  const right = await s3ForTests!()
  await expect(openStore({ ...right, secretKey: 'wrong' }).check()).rejects.toThrow(/S3_ACCESS_KEY and S3_SECRET_KEY/)
  await expect(s3Store({ ...right, endpoint: new URL('http://127.0.0.1:1') }, { firstPause: 1 }).check()).rejects.toThrow(/S3_ENDPOINT/)
})

describe('a service that fails', () => {
  let server: Server | undefined
  async function serve(answer: RequestListener): Promise<FileStore> {
    server = createServer(answer).listen(0, '127.0.0.1')
    await new Promise((resolve) => server!.once('listening', resolve))
    const endpoint = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)
    return s3Store({ kind: 's3', endpoint, bucket: 'wikis', region: 'x', accessKey: 'x', secretKey: 'x', prefix: '' }, { firstPause: 1, patience: 200, partSize: 10 })
  }
  const close = () => { server?.closeAllConnections(); server?.close() }

  test('is asked again', async () => {
    const answers = [503, 503, 200]
    const bodies: string[] = []
    const store = await serve(async (request, response) => { bodies.push(await text(request)); response.writeHead(answers.shift()!).end() })
    await store.write('a', Buffer.from('hello'))
    expect(bodies).toEqual(['hello', 'hello', 'hello'])
    close()
  })

  test('is told apart from one that lacks the bucket or expects another region', async () => {
    for (const [status, reason, setting] of [[404, 'NoSuchBucket', /S3_BUCKET/], [400, 'AuthorizationHeaderMalformed', /S3_REGION/]] as const) {
      const store = await serve((_, response) => { response.writeHead(status).end(`<Error><Code>${reason}</Code></Error>`) })
      await expect(store.check()).rejects.toThrow(setting)
      close()
    }
  })

  test('is given up on after four times, and at once if it refuses', async () => {
    let asked = 0
    let status = 500
    const store = await serve((_, response) => { asked++; response.writeHead(status).end('<Error><Code>Nope</Code></Error>') })
    await expect(store.write('a', Buffer.from('x'))).rejects.toThrow(/500 Nope/)
    expect(asked).toBe(4)
    status = 403
    await expect(store.write('a', Buffer.from('x'))).rejects.toThrow(/403 Nope/)
    expect(asked).toBe(5)
    close()
  })

  test('does not keep anyone waiting when it stops in the middle', async () => {
    const store = await serve((_, response) => { response.writeHead(200, { 'content-length': '100' }); response.write('half') })
    const stream = await store.read('a')
    await expect(text(stream)).rejects.toThrow(/stopped answering/)
    close()
    const silent = await serve(() => {})
    await expect(silent.size('a')).rejects.toThrow(/stopped answering/)
    close()
  })

  test('is told to forget the parts of an upload that did not work', async () => {
    const calls: string[] = []
    const store = await serve(async (request, response) => {
      request.resume()
      const query = new URL(request.url!, 'http://x').searchParams
      calls.push(`${request.method} ${query.get('partNumber') ?? ''}`)
      if (query.has('uploads')) response.end('<UploadId>1</UploadId>')
      else response.writeHead(query.get('partNumber') === '2' ? 403 : 200, { etag: '"x"' }).end()
    })
    await writeFile(join(folder, 'parts'), 'x'.repeat(25))
    await expect(store.writeFile('a', join(folder, 'parts'))).rejects.toThrow(/403/)
    expect(calls).toEqual(['POST ', 'PUT 1', 'PUT 2', 'DELETE '])
    close()
  })
})
