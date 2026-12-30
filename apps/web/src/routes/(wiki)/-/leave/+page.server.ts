import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  requireActor(event)
  const { wiki } = await event.parent()
  if (!wiki?.member) redirect(303, '/')
  return { wiki }
}

export const actions: Actions = {
  default: formAction(async (event) => {
    await core.members.leave(requireActor(event), (await currentWiki(event)).id)
    redirect(303, '/')
  }),
}
