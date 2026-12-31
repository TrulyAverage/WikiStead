import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { schema } from '@wikistead/db'
import { type Context, MINUTE } from './context.ts'

const { installation } = schema

/** Signed addresses last between one and two of these. */
const SIGNED_FOR = 10 * MINUTE

export interface Signature {
  until?: string
  sign?: string
}
export type FileAddresses = ReturnType<typeof createFileAddresses>

/** Makes the addresses of images. Those that not everyone may see are signed, and lead somewhere only for a while. */
export function createFileAddresses(context: Context) {
  let key: Promise<Buffer> | null = null

  function fileKey(): Promise<Buffer> {
    key ??= (async () => {
      await context.db.insert(installation).values({ id: 1, fileKey: randomBytes(32).toString('base64url') }).onConflictDoNothing()
      const [row] = await context.db.select().from(installation)
      return Buffer.from(row!.fileKey, 'base64url')
    })().catch((error) => {
      key = null
      throw error
    })
    return key
  }

  async function addressOf(path: string, open: boolean): Promise<string> {
    const url = new URL(path, context.filesUrl)
    if (open) return url.href
    const until = String((Math.ceil(context.now().getTime() / SIGNED_FOR) + 1) * SIGNED_FOR / 1000)
    url.searchParams.set('until', until)
    url.searchParams.set('sign', sign(await fileKey(), signedPart(path), until))
    return url.href
  }

  return {
    addressOf,

    /** The address of an image that waits. It names the version, so that nobody approves another one than they saw. */
    async ofWaiting({ id, version, name, file }: { id: string; version: number; name: string; file: { pageWidth: number | null } | null }): Promise<{ url: string; pageUrl: string }> {
      const start = `waiting/${id}/${version}`
      const url = await addressOf(`${start}/${encodeURIComponent(name)}`, false)
      return { url, pageUrl: file?.pageWidth ? await addressOf(`${start}/page/${encodeURIComponent(name)}`, false) : url }
    },

    async isSigned(path: string, { until = '', sign: given = '' }: Signature): Promise<boolean> {
      if (!/^\d{1,12}$/.test(until) || Number(until) * 1000 <= context.now().getTime()) return false
      const [expected, actual] = [Buffer.from(sign(await fileKey(), signedPart(path), until)), Buffer.from(given)]
      return expected.length === actual.length && timingSafeEqual(expected, actual)
    },
  }
}

/** Everything except the name at the end, which only makes addresses readable. */
const signedPart = (path: string) => path.slice(0, path.lastIndexOf('/'))
const sign = (key: Buffer, path: string, until: string) => createHmac('sha256', key).update(`${until}:${path}`).digest('base64url')
