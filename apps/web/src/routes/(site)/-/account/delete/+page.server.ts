import { redirect } from '@sveltejs/kit'
import { core, wikiUrl } from '#lib/server/app.ts'
import { deleteCookie } from '#lib/server/cookies.ts'
import { formAction } from '#lib/server/forms.ts'
import { requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const wikis = await core.accounts.onlyOwnerOf(actor)
  return { username: actor.username, wikis: wikis.map(({ address, name }) => ({ name, url: wikiUrl(address, `/-/enter?to=${encodeURIComponent('/-/members')}`) })) }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    await core.accounts.remove(requireActor(event), field('current'))
    deleteCookie(event.cookies, 'session')
    redirect(303, '/-/sign-in?deleted')
  }),
}
