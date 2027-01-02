import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { starters } from '#lib/server/element-page.ts'
import { formAction } from '#lib/server/forms.ts'
import { openWiki, showBody, showLook } from '#lib/server/pages.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  // Says so here to people who cannot make one.
  await core.elements.list(requireActor(event), (await currentWiki(event)).id)
  showBody(event, starters)
  return { starters, look: showLook(event, 'page', (await openWiki(event))?.look ?? null) }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const from = field('from')
    const label = field('label').trim() || (starters.list.find(({ id }) => id === from)?.label ?? '')
    const name = await core.elements.add(event.locals.actor, (await currentWiki(event)).id, { from, label, name: field('name') })
    redirect(303, `/-/elements/${name}`)
  }),
}
