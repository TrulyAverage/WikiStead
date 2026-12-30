import { config, core, wikiUrl } from '#lib/server/app.ts'
import { currentWiki, signInPath } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { place, actor } = event.locals
  if (place.kind === 'site' && !config.singleWiki) {
    const wikis = await core.frontPage()
    return { screen: 'front' as const, wikis: wikis.map(({ name, lettering, address }) => ({ name, lettering, url: wikiUrl(address) })) }
  }
  if (config.singleWiki && !await core.wikis.only()) return { screen: 'setup' as const }
  return { screen: 'wiki' as const, wiki: await core.wikis.open(actor, (await currentWiki(event)).id), signIn: signInPath(event) }
}
