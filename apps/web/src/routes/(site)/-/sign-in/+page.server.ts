import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { setCookie } from '#lib/server/cookies.ts'
import { formAction } from '#lib/server/forms.ts'
import { nextPath } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = (event) => {
  if (event.locals.actor) redirect(303, nextPath(event))
  return { next: event.url.searchParams.has('next') ? nextPath(event) : null, confirmed: event.url.searchParams.has('confirmed'), changed: event.url.searchParams.has('changed') }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const accountId = await core.accounts.checkPassword({ login: field('login'), password: field('password'), ip: event.getClientAddress() })
    const { key, expiresAt } = await core.sessions.start(accountId)
    setCookie(event.cookies, 'session', key, expiresAt)
    redirect(303, nextPath(event))
  }),
}
