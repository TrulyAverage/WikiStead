import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { deleteCookie } from '#lib/server/cookies.ts'
import { formAction } from '#lib/server/forms.ts'
import { HIDE_TOKEN } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = ({ setHeaders }) => setHeaders(HIDE_TOKEN)

export const actions: Actions = {
  default: formAction(async ({ url, cookies }, field) => {
    await core.accounts.resetPassword(url.searchParams.get('token') ?? '', field('password'))
    deleteCookie(cookies, 'session')
    redirect(303, '/-/sign-in?changed')
  }),
}
