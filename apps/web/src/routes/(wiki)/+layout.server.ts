import { error } from '@sveltejs/kit'
import { config, core } from '#lib/server/app.ts'
import { Problem } from '@wikistead/core'
import { currentWiki } from '#lib/server/place.ts'
import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = async (event) => {
  const { place, actor } = event.locals
  if (place.kind === 'nowhere') error(404, { message: 'There is no wiki here yet.', code: 'no-wiki' })
  if (place.kind === 'site' && !config.singleWiki) error(404, 'There is nothing at this address.')
  try {
    return { wiki: await core.wikis.open(actor, (await currentWiki(event)).id) }
  } catch (problem) {
    // People can ask to join a wiki they cannot read, or leave it. The screens for that show nothing about it.
    if (problem instanceof Problem && problem.code === 'private' && /\/(join|leave)$/.test(event.route.id ?? '')) return { wiki: null }
    throw problem
  }
}
