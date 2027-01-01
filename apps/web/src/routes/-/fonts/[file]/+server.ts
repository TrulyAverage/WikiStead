import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { error } from '@sveltejs/kit'
import { fontFile } from '@wikistead/theme/font-files'
import type { RequestHandler } from './$types'

/** The fonts of themes. */
export const GET: RequestHandler = ({ params }) => {
  const path = fontFile(params.file)
  if (!path) error(404, 'Not found')
  return new Response(Readable.toWeb(createReadStream(path)) as ReadableStream, { headers: { 'content-type': 'font/woff2', 'cache-control': 'public, max-age=31536000, immutable' } })
}
