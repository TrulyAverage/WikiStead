import { json } from '@sveltejs/kit'
import { formatPageName, Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** Pages to link to, for the editor. */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  try {
    const found = await core.pages.suggest(event.locals.actor, (await currentWiki(event)).id, event.url.searchParams.get('text') ?? '')
    return json({ pages: found.map((page) => ({ title: page.title, address: formatPageName(page) })) })
  } catch (problem) {
    // Some people may edit single pages of a wiki they cannot read.
    if (problem instanceof Problem && problem.code === 'private') return json({ pages: [] })
    throw problem
  }
}
