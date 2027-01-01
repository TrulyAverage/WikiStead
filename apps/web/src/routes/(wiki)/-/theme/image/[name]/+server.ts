import { error } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/**
 * Leads to an image of a theme. Its CSS is kept for a year, while an image can be replaced, deleted or limited to some
 * readers. Addresses with a signature last longer than this answer is kept.
 */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  const { name } = event.params
  const image = (await core.files.resolve(event.locals.actor, (await currentWiki(event)).id, [name], { published: true })).get(name)
  if (!image) error(404, 'There is no such image here.')
  return new Response(null, { status: 302, headers: { location: image.url, 'cache-control': 'private, max-age=300' } })
}
