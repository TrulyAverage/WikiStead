import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { element, pages } = await core.elements.edit(requireActor(event), (await currentWiki(event)).id, event.params.name)
  return { name: element.name, label: element.label, pages }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const to = field('name').trim()
    await core.elements.rename(event.locals.actor, (await currentWiki(event)).id, event.params.name, to)
    redirect(303, `/-/elements/${to}`)
  }),
}
