import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { type IncomingMessage, request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { type Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setTimeout as pause } from 'node:timers/promises'
import { AwsV4Signer } from 'aws4fetch'
import { type FileStore, type S3Options, tryOut } from './file-store.ts'

/** What can be sent more than once, in case the first time fails. */
interface Body {
  length: number
  hash: string
  open(): Readable | Buffer
}

interface Tuning {
  /** Larger files are sent in parts of this size. */
  partSize: number
  /** How long to wait while nothing moves. */
  patience: number
  /** The pause before the second attempt. Each one after that waits longer. */
  firstPause: number
}

const ATTEMPTS = 4

/** What the service answered, if it did not do what it was asked. */
class S3Error extends Error {
  status: number
  /** What the service calls it, such as `NoSuchBucket`. */
  reason: string
  code?: string

  constructor(status: number, reason: string, message: string) {
    super(`The storage service answered ${status} ${reason}: ${message}`)
    this.status = status
    this.reason = reason
    if (status === 404 && reason !== 'NoSuchBucket') this.code = 'ENOENT'
  }
}

/** Keeps files with a service that understands the S3 protocol. */
export function s3Store(options: S3Options, { partSize = 64_000_000, patience = 30_000, firstPause = 300 }: Partial<Tuning> = {}): FileStore {
  const { endpoint, bucket, region, accessKey, secretKey, prefix } = options
  const keys = new Map<string, ArrayBuffer>()

  const urlOf = (path: string, query = '') =>
    new URL(`${endpoint.pathname.replace(/\/$/, '')}/${[bucket, ...`${prefix}${path}`.split('/')].map(encodeURIComponent).join('/')}${query}`, endpoint)

  async function send(method: string, url: URL, { body, headers = {} }: { body?: Body; headers?: Record<string, string> }): Promise<IncomingMessage> {
    const signed = await new AwsV4Signer({
      method, url: url.href, service: 's3', region, accessKeyId: accessKey, secretAccessKey: secretKey, cache: keys,
      headers: { ...headers, 'x-amz-content-sha256': body?.hash ?? hashOf(Buffer.alloc(0)) },
    }).sign()
    return new Promise((resolve, reject) => {
      const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, {
        method, headers: { ...Object.fromEntries(signed.headers as unknown as Iterable<[string, string]>), 'content-length': String(body?.length ?? 0) },
      })
      let answer: IncomingMessage | undefined
      request.setTimeout(patience, () => {
        // Whoever reads slowly leaves data waiting here, which is no fault of the service.
        if (!answer || answer.readableLength === 0) request.destroy(new Error('The storage service stopped answering.'))
      })
      request.on('error', (error) => { answer?.destroy(error); reject(error) })
      request.on('response', (response) => { answer = response; resolve(response) })
      const content = body?.open()
      if (!content || Buffer.isBuffer(content)) request.end(content)
      else pipeline(content, request).catch(reject)
    })
  }

  /** Sends a request until it is answered. What the service refuses for good is an error at once. */
  async function call(method: string, path: string, { query, ...more }: { query?: string; body?: Body; headers?: Record<string, string> } = {}): Promise<IncomingMessage> {
    for (let attempt = 1; ; attempt++) {
      let failure: Error
      try {
        const answer = await send(method, urlOf(path, query), more)
        const status = answer.statusCode!
        if (status < 300) return answer
        const text = await readAll(answer)
        failure = new S3Error(status, tag(text, 'Code') ?? '', tag(text, 'Message') ?? '')
        if (status < 500 && status !== 429) throw failure
      } catch (error) {
        if (error instanceof S3Error && error.status < 500 && error.status !== 429) throw error
        failure = error as Error
      }
      if (attempt === ATTEMPTS) throw failure
      await pause(firstPause * 3 ** (attempt - 1) * (0.5 + Math.random()))
    }
  }

  const done = async (answer: Promise<IncomingMessage>) => void (await answer).resume()

  async function writeParts(path: string, source: string, size: number): Promise<void> {
    const id = tag(await readAll(await call('POST', path, { query: '?uploads=' })), 'UploadId')
    if (!id) throw new Error('The storage service did not start an upload in parts.')
    const upload = `uploadId=${encodeURIComponent(id)}`
    try {
      const parts: string[] = []
      for (let start = 0; start < size; start += partSize) {
        const number = parts.length + 1
        const answer = await call('PUT', path, { query: `?partNumber=${number}&${upload}`, body: await bodyOf(source, start, Math.min(start + partSize, size) - 1) })
        answer.resume()
        parts.push(`<Part><PartNumber>${number}</PartNumber><ETag>${answer.headers.etag}</ETag></Part>`)
      }
      const list = Buffer.from(`<CompleteMultipartUpload>${parts.join('')}</CompleteMultipartUpload>`)
      const result = await readAll(await call('POST', path, { query: `?${upload}`, body: bodyFrom(list) }))
      // This can fail after the service has already answered that all is well.
      if (/<Error>/.test(result)) throw new S3Error(500, tag(result, 'Code') ?? '', tag(result, 'Message') ?? '')
    } catch (error) {
      // The service would keep the parts, and charge for them.
      await done(call('DELETE', path, { query: `?${upload}` })).catch(() => {})
      throw error
    }
  }

  const store: FileStore = {
    write: (path, data) => done(call('PUT', path, { body: bodyFrom(data) })),
    async writeFile(path, source) {
      const { size } = await stat(source)
      if (size > partSize) await writeParts(path, source, size)
      else await done(call('PUT', path, { body: size === 0 ? bodyFrom(Buffer.alloc(0)) : await bodyOf(source, 0, size - 1) }))
    },
    read: (path, range) => call('GET', path, range ? { headers: { range: `bytes=${range.start}-${range.end}` } } : {}),
    async size(path) {
      try {
        const answer = await call('HEAD', path)
        answer.resume()
        return Number(answer.headers['content-length'])
      } catch (error) {
        if ((error as S3Error).code === 'ENOENT') return null
        throw error
      }
    },
    async remove(path) {
      await done(call('DELETE', path)).catch((error) => { if (error.code !== 'ENOENT') throw error })
    },
    free: async () => null,
    async check() {
      await tryOut(store).catch((error: Error) => { throw new Error(`Files cannot be stored with the S3 service. Look at ${settingFor(error)}. ${error.message}`) })
    },
  }
  return store
}

function settingFor(error: Error): string {
  if (!(error instanceof S3Error)) return 'S3_ENDPOINT'
  if (error.reason === 'NoSuchBucket') return 'S3_BUCKET'
  if (/Region|AuthorizationHeaderMalformed|PermanentRedirect/i.test(error.reason)) return 'S3_REGION'
  return error.status === 401 || error.status === 403 ? 'S3_ACCESS_KEY and S3_SECRET_KEY' : 'S3_ENDPOINT and S3_BUCKET'
}

const hashOf = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const bodyFrom = (data: Buffer): Body => ({ length: data.length, hash: hashOf(data), open: () => data })

/** A part of a file. It is read twice, so that it never has to be in memory as a whole. */
async function bodyOf(source: string, start: number, end: number): Promise<Body> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(source, { start, end }), hash)
  return { length: end - start + 1, hash: hash.digest('hex'), open: () => createReadStream(source, { start, end }) }
}

async function readAll(answer: IncomingMessage): Promise<string> {
  let text = ''
  for await (const chunk of answer.setEncoding('utf8')) if (text.length < 100_000) text += chunk
  return text
}

const tag = (text: string, name: string): string | undefined => new RegExp(`<${name}>([^<]*)</${name}>`).exec(text)?.[1]
