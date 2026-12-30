import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { setCookie } from '#lib/server/cookies.ts'
import { formAction } from '#lib/server/forms.ts'
import { nextPath } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

const DAY = 24 * 60 * 60 * 1000

export const load: PageServerLoad = (event) => {
  if (event.locals.actor) redirect(303, nextPath(event))
  return { next: event.url.searchParams.has('next') ? nextPath(event) : null }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const { accountId, mailed } = await core.accounts.signUp({
      username: field('username'), email: field('email'), password: field('password'), ip: event.getClientAddress(),
    })
    const { key, expiresAt } = await core.sessions.start(accountId)
    setCookie(event.cookies, 'session', key, expiresAt)
    // The mailed link opens later, perhaps in another tab, and continues from here.
    if (event.url.searchParams.has('next')) setCookie(event.cookies, 'next', nextPath(event), new Date(Date.now() + DAY))
    redirect(303, mailed ? nextPath(event, '/-/account?welcome') : '/-/account?mail-failed')
  }),
}
