import { config, core, wikiUrl } from '#lib/server/app.ts'
import { requireActor } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const restore = await core.transfers.find(actor, event.params.id)
  const again = new URLSearchParams({ name: restore.name === restore.address ? '' : restore.name, ...(config.singleWiki ? {} : { address: restore.address }) })
  return {
    restore, again: `/-/restore?${again}`, url: config.singleWiki ? '/' : wikiUrl(restore.address, '/-/enter?to=%2F'),
    needsApproval: config.approveWikis && !actor.operator,
  }
}
