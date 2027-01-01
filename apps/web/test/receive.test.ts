import { once } from 'node:events'
import { readdir, readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { type AddressInfo, connect } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname } from 'node:path'
import { Problem } from '@wikistead/core'
import { afterEach, expect, test } from 'vitest'
import { type Receiving, receive } from '../src/lib/server/receive.ts'

const problem = (code: string, more: object = {}) => expect.objectContaining({ name: 'Problem', code, ...more })
const field = (name: string, value: string) => `--b\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
const file = (name = 'archive', filename = 'wiki.zip') => `--b\r\nContent-Disposition: form-data; name="${name}"; filename="${filename}"\r\nContent-Type: application/zip\r\n\r\n`
const START = field('name', 'Haven ⚓') + field('address', 'haven') + file()
const END = '\r\n--b--\r\n'

/** A request whose body is made as it is read. `read` says how much that was. */
function requestOf(chunks: Iterable<string | Uint8Array | Error> | AsyncIterable<string | Uint8Array | Error>, type = 'multipart/form-data; boundary=b') {
  const count = { read: 0 }
  const iterator = (async function* () { yield* chunks })()
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await iterator.next()
      if (done) return controller.close()
      if (value instanceof Error) return controller.error(value)
      const data = typeof value === 'string' ? Buffer.from(value) : value
      count.read += data.length
      controller.enqueue(new Uint8Array(data))
    },
  }, { highWaterMark: 0 })
  return { request: new Request('http://x/', { method: 'POST', body, duplex: 'half', headers: { 'content-type': type } } as RequestInit), count }
}
const options: Receiving = { person: 'ana', field: 'archive', needed: ['name', 'address'], most: 10_000_000, accept: async () => {}, before: async () => {}, room: async () => {} }
const left = async () => (await readdir(tmpdir())).filter((name) => name.startsWith(`wikistead-upload-${process.pid}-`))
afterEach(async () => expect(await left()).toEqual([]))

test('a form is read and its archive is stored', async () => {
  const data = Buffer.from(Array.from({ length: 300_000 }, (_, index) => (index * 7) % 256))
  const seen: unknown[] = []
  const { request } = requestOf([START.slice(0, 30), START.slice(30), data.subarray(0, 100_001), data.subarray(100_001), END])
  const received = await receive(request, { ...options, accept: async (fields) => void seen.push({ ...fields }) })
  expect(received.fields).toEqual({ name: 'Haven ⚓', address: 'haven' })
  expect(seen).toEqual([received.fields])
  expect((await readFile(received.path)).equals(data)).toBe(true)
  expect((await stat(dirname(received.path))).mode & 0o077).toBe(0)
  await received.remove()
})

test('nothing of the archive is stored before the rest is accepted', async () => {
  const more = function* () { yield START; for (let index = 0; index < 100; index++) yield Buffer.alloc(64_000) }
  const { request, count } = requestOf(more())
  await expect(receive(request, { ...options, accept: async () => { throw new Problem('address-taken', 'Taken', { field: 'address' }) } })).rejects.toEqual(problem('address-taken'))
  expect(count.read).toBeLessThan(1_000_000)
})

test('an archive that is too large ends where the limit is', async () => {
  const more = function* () { yield START; for (let index = 0; index < 1000; index++) yield Buffer.alloc(64_000) }
  const { request, count } = requestOf(more())
  await expect(receive(request, { ...options, most: 5_000_000 })).rejects.toEqual(problem('archive-too-large', { field: 'archive' }))
  expect(count.read).toBeLessThan(8_000_000)
})

test.each([
  ['a connection that ends', [START, Buffer.alloc(100_000), new Error('aborted')], 'upload-ended'],
  ['an end without the last boundary', [START, Buffer.alloc(100_000)], 'upload-ended'],
  ['an end inside of a field', [field('name', 'x').slice(0, 20)], 'upload-ended'],
  ['a boundary that never comes', Array.from({ length: 50 }, () => Buffer.alloc(64_000, 'x')), 'upload-ended'],
  ['the archive before the rest', [field('name', 'x'), file(), 'zip', `\r\n${field('address', 'haven')}`, END], 'invalid'],
  ['two archives', [START, 'zip', `\r\n${file()}`, 'zip', END], 'invalid'],
  ['a file in another field', [field('name', 'x'), field('address', 'haven'), file('other'), 'zip', END], 'invalid'],
  ['no archive', [START.replace('wiki.zip', ''), END], 'invalid'],
  ['an empty archive', [START, END], 'invalid'],
  ['no field for the archive', [field('name', 'x'), field('address', 'haven').trimEnd(), END], 'invalid'],
  ['a hundred fields', [...Array.from({ length: 100 }, () => field('x', 'y')), START, 'zip', END], 'invalid'],
] as [string, (string | Uint8Array | Error)[], string][])('%s is a problem and leaves nothing', async (_, chunks, code) => {
  await expect(receive(requestOf(chunks).request, options)).rejects.toEqual(problem(code))
})

test('other kinds of requests are a problem', async () => {
  for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) await expect(receive(requestOf(['x'], type).request, options)).rejects.toEqual(problem('invalid'))
})

test('a field cannot get in the way of others', async () => {
  const { request } = requestOf([field('__proto__', 'x'), field('constructor', 'x'), START, 'zip', END])
  const { fields, remove } = await receive(request, options)
  expect(fields).toEqual({ name: 'Haven ⚓', address: 'haven' })
  await remove()
})

test('an upload that stands still is given up', async () => {
  const never = async function* () { yield START; yield 'zip'; await new Promise(() => {}) }
  await expect(receive(requestOf(never()).request, { ...options, patience: 100 })).rejects.toEqual(problem('upload-ended'))
})

test('a form that arrives in tiny parts does not keep its place', async () => {
  const slowly = async function* (text: string) { for (;;) { yield text; await new Promise((resolve) => setTimeout(resolve, 20)) } }
  const fields = async function* () { yield field('name', 'x').slice(0, 50); yield* slowly('x') }
  await expect(receive(requestOf(fields()).request, { ...options, patience: 200, fieldsWithin: 300 })).rejects.toEqual(problem('upload-slow'))
  const archive = async function* () { yield START; yield* slowly('zip') }
  await expect(receive(requestOf(archive()).request, { ...options, patience: 200, fieldsWithin: 300, grace: 500 })).rejects.toEqual(problem('upload-slow'))
})

test('a slow upload goes on as long as enough of it arrives', async () => {
  const steady = async function* () { yield START; for (let index = 0; index < 20; index++) { yield Buffer.alloc(10_000); await new Promise((resolve) => setTimeout(resolve, 20)) } yield END }
  await (await receive(requestOf(steady()).request, { ...options, grace: 100, slowest: 100_000 })).remove()
})

test('someone who cannot restore anything takes nobody\'s place', async () => {
  const { request, count } = requestOf([START, 'zip', END])
  await expect(receive(request, { ...options, before: async () => { throw new Problem('unverified', 'x') } })).rejects.toEqual(problem('unverified'))
  expect(count.read).toBe(0)
})

test('there has to be room for everything that is on its way', async () => {
  let go!: () => void
  const gate = new Promise<void>((resolve) => { go = resolve })
  const asked: number[] = []
  const room = async (bytes: number) => { asked.push(bytes); if (bytes > 2_500_000) throw new Problem('no-room', 'x') }
  const send = (person: string, length?: number) => {
    const { request } = requestOf([START, 'zip', END])
    if (length) request.headers.set('content-length', String(length))
    return receive(request, { ...options, person, room, accept: () => gate })
  }
  const first = send('ana', 2_000_000)
  await expect(send('bea', 1_000_000)).rejects.toEqual(problem('no-room'))
  // Without a size, it could be as large as is allowed.
  await expect(send('joe')).rejects.toEqual(problem('no-room'))
  expect(asked).toEqual([2_000_000, 3_000_000, 13_000_000])
  go()
  await (await first).remove()
})

test('four people can send an archive at the same time', async () => {
  let go!: () => void
  const gate = new Promise<void>((resolve) => { go = resolve })
  const slow = (person: string) => receive(requestOf([START, 'zip', END]).request, { ...options, person, accept: () => gate })
  const first = ['ana', 'bea', 'kim', 'lou'].map(slow)
  await expect(slow('ana')).rejects.toEqual(problem('restore-running'))
  await expect(slow('joe')).rejects.toEqual(problem('busy'))
  go()
  const received = await Promise.all(first)
  // Their place is free once the archive is no longer needed.
  await expect(slow('joe')).rejects.toEqual(problem('busy'))
  for (const { remove } of received) await remove()
  await (await slow('joe')).remove()
})

test('2 GB need no more memory than a few', async () => {
  const chunk = Buffer.alloc(1_000_000, 'some of an archive')
  const more = function* () { yield START; for (let index = 0; index < 2000; index++) yield chunk; yield END }
  const before = process.memoryUsage().rss
  let most = 0
  const watch = setInterval(() => { most = Math.max(most, process.memoryUsage().rss) }, 50)
  const { path, remove } = await receive(requestOf(more()).request, { ...options, most: 3_000_000_000 })
  clearInterval(watch)
  expect((await stat(path)).size).toBe(2_000_000_000)
  await remove()
  expect((most - before) / 1e6).toBeLessThan(250)
})

test('over a real connection, someone who is refused still gets the answer', async () => {
  const server = createServer((request, response) => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) { request.on('data', (chunk) => { controller.enqueue(new Uint8Array(chunk)); if (controller.desiredSize! <= 0) request.pause() }) },
      pull() { request.resume() },
      cancel(reason) { request.destroy(reason) },
    })
    const incoming = new Request('http://x/', { method: 'POST', body, duplex: 'half', headers: { 'content-type': request.headers['content-type']! } } as RequestInit)
    receive(incoming, { ...options, accept: async () => { throw new Problem('wiki-limit', 'Too many') } }).catch((error) => response.end(error.code))
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const socket = connect((server.address() as AddressInfo).port, '127.0.0.1')
  const size = 3_000_000
  socket.write(`POST / HTTP/1.1\r\nHost: x\r\nContent-Type: multipart/form-data; boundary=b\r\nContent-Length: ${Buffer.byteLength(START) + size}\r\n\r\n${START}`)
  socket.write(Buffer.alloc(size))
  const [answer] = await once(socket, 'data')
  expect(answer.toString()).toContain('wiki-limit')
  socket.destroy()
  server.close()
})

test('a request that says it is too large is refused before anything is read', async () => {
  const { request, count } = requestOf([START, 'zip', END])
  request.headers.set('content-length', '20000000')
  await expect(receive(request, options)).rejects.toEqual(problem('archive-too-large', { field: 'archive' }))
  expect(count.read).toBe(0)
})
