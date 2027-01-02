import { core } from '#lib/server/app.ts'
import { preview } from '#lib/server/element-page.ts'
import { openWiki, showBody, showLook } from '#lib/server/pages.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const number = /^\d{1,9}$/.test(event.params.number) ? Number(event.params.number) : 0
  const [{ shown, ...version }, wiki] = await Promise.all([core.elements.version(actor, id, event.params.name, number), openWiki(event)])
  const view = await preview(event, id, shown, () => null)
  showBody(event, view)
  return { number, version, view, look: showLook(event, 'page', wiki?.look ?? null) }
}
