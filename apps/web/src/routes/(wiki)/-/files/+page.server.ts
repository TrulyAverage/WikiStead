import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const deleted = event.url.searchParams.has('deleted')
  const after = event.url.searchParams.get('after') ?? undefined
  return { deleted, ...await core.files.list(event.locals.actor, (await currentWiki(event)).id, { after, deleted }) }
}

export const actions: Actions = {
  undelete: formAction(async (event, field) => {
    await core.files.undelete(event.locals.actor, readId(field, 'fileId'))
  }),
}
