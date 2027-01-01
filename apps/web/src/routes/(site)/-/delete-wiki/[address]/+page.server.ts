import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { requireOwnWiki } from '#lib/server/own-wiki.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => ({ own: await requireOwnWiki(event), kept: event.url.searchParams.has('kept') })

export const actions: Actions = {
  delete: formAction(async (event, field) => {
    const { id } = await requireOwnWiki(event)
    await core.wikis.delete(event.locals.actor, id, { address: field('address'), password: field('current') })
    redirect(303, event.url.pathname)
  }),
  keep: formAction(async (event) => {
    await core.wikis.keep(event.locals.actor, (await requireOwnWiki(event)).id)
    redirect(303, `${event.url.pathname}?kept`)
  }),
}
