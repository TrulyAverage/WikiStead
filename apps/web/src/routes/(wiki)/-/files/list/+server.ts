import { json } from '@sveltejs/kit'
import { Problem } from '@wikistead/core'
import { config, core } from '#lib/server/app.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** The images of a wiki, for the editor. */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  const limit = config.uploadLimit
  try {
    return json({ ...await core.files.list(event.locals.actor, (await currentWiki(event)).id, { after: event.url.searchParams.get('after') ?? undefined }), limit })
  } catch (problem) {
    // Some people may edit single pages of a wiki they cannot read.
    if (problem instanceof Problem && problem.code === 'private') return json({ files: [], next: null, limit })
    throw problem
  }
}
