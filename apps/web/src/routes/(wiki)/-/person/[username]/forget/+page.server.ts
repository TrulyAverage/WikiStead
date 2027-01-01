import { error, redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const profile = await core.people.find(requireActor(event), (await currentWiki(event)).id, event.params.username)
  if (!profile.mayForget) error(403, { message: 'Only an owner can remove the names of people who came here with an archive.', code: 'not-allowed' })
  return { profile }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    await core.people.forget(event.locals.actor, (await currentWiki(event)).id, readId(field, 'accountId'))
    redirect(303, `/-/person/${encodeURIComponent(event.params.username!)}`)
  }),
}
