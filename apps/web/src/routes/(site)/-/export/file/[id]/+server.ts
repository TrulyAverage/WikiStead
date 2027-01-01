import { Readable } from 'node:stream'
import { error } from '@sveltejs/kit'
import { Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { statusOf } from '#lib/server/forms.ts'
import { readRange } from '#lib/server/range.ts'
import type { RequestHandler } from './$types'

/** An archive. It can be downloaded in parts, so that a connection that breaks does not mean starting over. */
export const GET: RequestHandler = async ({ locals, params, request }) => {
  const open = (range?: { start: number; end: number }) => core.transfers.open(locals.actor, params.id, range).catch((problem) => {
    if (problem instanceof Problem) throw error(statusOf(problem), problem.message)
    throw problem
  })
  const tag = `"${params.id}"`
  const whole = await open()
  const { bytes, name } = whole
  const asked = request.headers.get('range')
  const range = asked && [null, tag].includes(request.headers.get('if-range')) ? readRange(asked, bytes) : null
  const headers = { 'accept-ranges': 'bytes', etag: tag }
  if (range === 'outside') {
    whole.stream.destroy()
    return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${bytes}` } })
  }
  let { stream } = whole
  if (range || request.method === 'HEAD') stream.destroy()
  if (range && request.method !== 'HEAD') stream = (await open(range)).stream
  return new Response(request.method === 'HEAD' ? null : Readable.toWeb(stream) as ReadableStream, {
    status: range ? 206 : 200,
    headers: {
      ...headers, 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${name}"`,
      'content-length': String(range ? range.end - range.start + 1 : bytes), ...(range && { 'content-range': `bytes ${range.start}-${range.end}/${bytes}` }),
    },
  })
}
