import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { findPageFor } from '#lib/server/pages.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => ({ page: await findPageFor(event, 'delete', 'delete') })

export const actions: Actions = {
  default: formAction(async (event, field) => {
    await core.pages.delete(event.locals.actor, readId(field, 'pageId'), field('summary'))
    redirect(303, '/-/deleted')
  }),
}
