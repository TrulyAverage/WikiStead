import { json } from '@sveltejs/kit'
import { parsePageName, Problem } from '@wikistead/core'
import type { KnownElement } from '#lib/edit/own-elements.ts'
import { core } from '#lib/server/app.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** The elements that the wiki made itself, for the editor. `page` is the page that someone wants to edit. */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  const { actor } = event.locals
  if (!actor) throw new Problem('signed-out', 'Sign in to continue.')
  const { id } = await currentWiki(event)
  try {
    await core.wikis.open(actor, id)
  } catch (problem) {
    // Some people may edit single pages of a wiki they cannot read.
    const address = problem instanceof Problem && problem.code === 'private' ? parsePageName(event.url.searchParams.get('page') ?? '') : null
    const found = address && await core.pages.find(actor, id, address)
    if (found?.kind !== 'page' || !found.page.can.edit) throw problem
  }
  const elements = (await core.elements.all(id)).map(({ name, label, about, fields, content, document, versionId, css, formerNames }): KnownElement => ({ name, label, about, fields, content, document, versionId, css, formerNames }))
  return json({ elements }, { headers: { 'cache-control': 'private, no-store' } })
}
