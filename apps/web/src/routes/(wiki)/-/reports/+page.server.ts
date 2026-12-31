import { core } from '#lib/server/app.ts'
import { formAction, UUID } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { searchParams } = event.url
  const settled = searchParams.has('settled')
  return { settled, ...await core.reports.list(requireActor(event), (await currentWiki(event)).id, { settled, before: searchParams.get('before') ?? undefined }) }
}

export const actions: Actions = {
  settle: formAction(async (event, field, data) => {
    const ids = data.getAll('report').filter((id): id is string => typeof id === 'string' && UUID.test(id))
    await core.reports.settle(event.locals.actor, (await currentWiki(event)).id, ids, field('note'))
  }),
}
