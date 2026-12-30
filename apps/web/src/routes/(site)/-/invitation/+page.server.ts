import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { enterWiki, HIDE_TOKEN } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

const tokenOf = (url: URL) => url.searchParams.get('token') ?? ''

export const load: PageServerLoad = async ({ url, setHeaders }) => {
  setHeaders(HIDE_TOKEN)
  return { invitation: await core.members.readInvitation(tokenOf(url)) }
}

export const actions: Actions = {
  default: formAction(async ({ url, locals }) => {
    const { address } = await core.members.acceptInvitation(locals.actor, tokenOf(url))
    enterWiki(address)
  }),
}
