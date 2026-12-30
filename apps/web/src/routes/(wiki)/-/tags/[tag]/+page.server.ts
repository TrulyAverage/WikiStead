import { parseCategory } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  // Tags follow the same rules as categories.
  const tag = parseCategory(event.params.tag) ?? event.params.tag
  const after = event.url.searchParams.get('after') ?? undefined
  return { tag, ...await core.pages.list(event.locals.actor, (await currentWiki(event)).id, { tag, after }) }
}
