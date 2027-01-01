import { config, siteUrl } from '#lib/server/app.ts'
import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = ({ locals }) => ({
  place: locals.place.kind,
  address: locals.place.kind === 'nowhere' ? locals.place.address : null,
  siteUrl: siteUrl().slice(0, -1),
  singleWiki: config.singleWiki,
  sourceUrl: config.sourceUrl,
  links: [['Terms', config.termsUrl], ['Privacy', config.privacyUrl], ['Contact', config.contactUrl]].flatMap(([name, url]) => (name && url ? [{ name, url }] : [])),
  person: locals.actor && { username: locals.actor.username, verified: locals.actor.verified, operator: locals.actor.operator },
})
