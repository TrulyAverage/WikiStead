import { error } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** The CSS of one version of a theme. It says nothing about the wiki, so it is the same for everyone. */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  const css = await core.themes.css((await currentWiki(event)).id, event.params.version)
  if (css === null) error(404, 'There is no such theme here.')
  return new Response(css, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' } })
}
