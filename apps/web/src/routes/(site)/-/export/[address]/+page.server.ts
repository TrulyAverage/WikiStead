import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { requireOwnWiki } from '#lib/server/own-wiki.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const own = await requireOwnWiki(event)
  return { own, ...await core.transfers.list(event.locals.actor, own.id) }
}

export const actions: Actions = {
  default: formAction(async (event) => {
    await core.transfers.export(event.locals.actor, (await requireOwnWiki(event)).id)
    redirect(303, event.url.pathname)
  }),
}
