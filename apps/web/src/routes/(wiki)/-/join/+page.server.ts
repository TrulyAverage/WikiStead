import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  requireActor(event)
  if ((await event.parent()).wiki?.member) redirect(303, '/')
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    await core.members.join(event.locals.actor, (await currentWiki(event)).id, field('message'))
    redirect(303, '/')
  }),
}
