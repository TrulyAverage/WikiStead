import { redirect } from '@sveltejs/kit'
import { safePath } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { deleteCookie, readCookie } from '#lib/server/cookies.ts'
import { formAction } from '#lib/server/forms.ts'
import { HIDE_TOKEN } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = ({ setHeaders }) => setHeaders(HIDE_TOKEN)

export const actions: Actions = {
  // Mail programs open links by themselves, so the link counts only once the button is pressed.
  default: formAction(async ({ url, locals, cookies }) => {
    const { accountId } = await core.accounts.verifyEmail(url.searchParams.get('token') ?? '')
    const saved = readCookie(cookies, 'next')
    const next = saved ? safePath(saved) : '/-/account?confirmed'
    deleteCookie(cookies, 'next')
    if (locals.actor?.accountId === accountId) redirect(303, next)
    if (locals.actor) return { other: true }
    redirect(303, `/-/sign-in?confirmed&next=${encodeURIComponent(next)}`)
  }),
}
