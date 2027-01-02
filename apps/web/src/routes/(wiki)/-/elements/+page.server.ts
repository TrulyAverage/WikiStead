import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => core.elements.list(requireActor(event), (await currentWiki(event)).id)

export const actions: Actions = {
  restore: formAction(async (event, field) => {
    await core.elements.restore(event.locals.actor, (await currentWiki(event)).id, field('name'))
    return { text: 'The element is back, and pages show it again.' }
  }),
}
