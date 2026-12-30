import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { address } = await currentWiki(event)
  // Not from the layout, which has nothing about a wiki that this person's role may not read.
  const membership = (await core.wikis.mine(actor)).find((wiki) => wiki.address === address)
  if (!membership) redirect(303, '/')
  return { membership }
}

export const actions: Actions = {
  default: formAction(async (event) => {
    await core.members.leave(requireActor(event), (await currentWiki(event)).id)
    redirect(303, '/')
  }),
}
