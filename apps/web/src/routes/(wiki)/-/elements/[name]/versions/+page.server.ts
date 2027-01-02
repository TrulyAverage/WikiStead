import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const number = (name: string) => Number(event.url.searchParams.get(name)) || undefined
  const [{ element, pages }, { versions, more }] = await Promise.all([core.elements.edit(actor, id, event.params.name), core.elements.versions(actor, id, event.params.name, { before: number('before') })])
  return { element: { name: element.name, label: element.label, number: element.number }, pages, versions, more, published: number('published') === element.number }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const { number } = await core.elements.bringBack(event.locals.actor, (await currentWiki(event)).id, event.params.name, Number(field('number')))
    redirect(303, `/-/elements/${event.params.name}/versions?published=${number}`)
  }),
}
