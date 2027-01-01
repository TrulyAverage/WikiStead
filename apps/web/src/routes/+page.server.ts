import { config, core, wikiUrl } from '#lib/server/app.ts'
import { countsFor, openWiki, readPage } from '#lib/server/pages.ts'
import { currentWiki, signInPath } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { place } = event.locals
  if (place.kind === 'site' && !config.singleWiki) {
    const wikis = await core.frontPage()
    return { screen: 'front' as const, wikis: wikis.map(({ name, lettering, address }) => ({ name, lettering, url: wikiUrl(address) })) }
  }
  if (config.singleWiki && !await core.wikis.only()) return { screen: 'setup' as const }
  await currentWiki(event)
  const wiki = await openWiki(event)
  return { screen: 'wiki' as const, area: true, wiki, counts: await countsFor(event, wiki), signIn: signInPath(event), ...await readPage(event, { category: '', name: 'home' }) }
}
