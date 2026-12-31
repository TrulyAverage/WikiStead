import { error } from '@sveltejs/kit'
import { config, core } from '#lib/server/app.ts'
import { countsFor, openWiki } from '#lib/server/pages.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { LayoutServerLoad } from './$types'

/**
 * People can ask to join a wiki they cannot read, or leave it, and single pages of it can be open to them. These
 * screens check for themselves what to show, and show nothing about the wiki.
 */
const WITHOUT_WIKI = /\/(join|leave|report|upload|waiting\/\[id\]|files\/view\/\[name\]|(.*\/)?\[\[?page\]?\](\/.*)?)$/

export const load: LayoutServerLoad = async (event) => {
  const { place } = event.locals
  if (place.kind === 'nowhere') error(404, { message: 'There is no wiki here yet.', code: 'no-wiki' })
  if (place.kind === 'site' && !config.singleWiki) error(404, 'There is nothing at this address.')
  const { id } = await currentWiki(event)
  const wiki = WITHOUT_WIKI.test(event.route.id ?? '') ? await openWiki(event) : await core.wikis.open(event.locals.actor, id)
  return { wiki, counts: await countsFor(event, wiki) }
}
