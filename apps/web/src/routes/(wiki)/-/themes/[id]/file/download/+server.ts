import { Readable } from 'node:stream'
import { error } from '@sveltejs/kit'
import { Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { statusOf } from '#lib/server/forms.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** A theme as a file. */
export const GET: RequestHandler = async (event) => {
  const { name, data } = await core.themes.writeFile(event.locals.actor, (await currentWiki(event)).id, event.params.id).catch((problem) => {
    if (problem instanceof Problem) throw error(statusOf(problem), problem.message)
    throw problem
  })
  if (event.request.method === 'HEAD') data.destroy()
  return new Response(event.request.method === 'HEAD' ? null : Readable.toWeb(data) as ReadableStream, {
    headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="theme.theme.zip"; filename*=UTF-8''${encodeURIComponent(name)}` },
  })
}
