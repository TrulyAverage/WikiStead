import { error, redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const account = readId((name) => event.url.searchParams.get(name) ?? '', 'account')
  const member = await core.members.find(actor, (await currentWiki(event)).id, account)
  if (!member) error(404, 'This person is not a member.')
  if (!member.mayGive.includes('owner')) error(403, 'You may not do this.')
  return { member }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const { id } = await currentWiki(event)
    await core.members.setRole(event.locals.actor, id, readId(field, 'account'), 'owner')
    redirect(303, '/-/members')
  }),
}
