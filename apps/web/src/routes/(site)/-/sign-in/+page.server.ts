import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { setSession } from '#lib/server/cookies.ts'
import { formAction } from '#lib/server/forms.ts'
import { nextPath } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = (event) => {
  if (event.locals.actor) redirect(303, nextPath(event))
  return { next: event.url.searchParams.has('next') ? nextPath(event) : null, confirmed: event.url.searchParams.has('confirmed'), changed: event.url.searchParams.has('changed'), deleted: event.url.searchParams.has('deleted') }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const accountId = await core.accounts.checkPassword({ login: field('login'), password: field('password'), ip: event.getClientAddress() })
    const { key } = await core.sessions.start(accountId)
    setSession(event.cookies, key)
    redirect(303, nextPath(event))
  }),
}
