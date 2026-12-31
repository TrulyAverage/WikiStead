import { error, redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { readBlock } from '#lib/server/moderation.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const profile = await core.people.find(requireActor(event), (await currentWiki(event)).id, event.params.username)
  if (!profile.mayModerate) error(403, { message: 'You can only do this to people below your own role.', code: 'not-allowed' })
  return { profile }
}

export const actions: Actions = {
  block: formAction(async (event, field) => {
    await core.blocks.block(event.locals.actor, (await currentWiki(event)).id, readId(field, 'accountId'), readBlock(field))
    redirect(303, `/-/person/${encodeURIComponent(event.params.username!)}`)
  }),
  unblock: formAction(async (event, field) => {
    await core.blocks.unblock(event.locals.actor, (await currentWiki(event)).id, readId(field, 'accountId'))
    redirect(303, field('back') === 'list' ? '/-/blocks' : `/-/person/${encodeURIComponent(event.params.username!)}`)
  }),
}
