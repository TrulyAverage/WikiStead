import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const { searchParams } = event.url
  const person = searchParams.get('person')?.trim() ?? ''
  const declined = searchParams.has('declined')
  const before = searchParams.get('before') ?? undefined
  const { can } = await core.wikis.open(actor, id)
  const list = await core.waiting.list(actor, id, { person: person || undefined, status: declined ? 'declined' : 'waiting', before })
  return {
    ...list, person, declined,
    // Whose changes the form below the list is about.
    about: can.moderate && person && !declined && list.changes.length > 0 ? await core.people.find(actor, id, person).then(({ accountId }) => accountId) : null, done: ['approved', 'declined'].find((done) => done === searchParams.get('done')) ?? null,
    // Someone who does not moderate has few changes, so theirs are all on one screen.
    turnedDown: can.moderate || declined ? [] : (await core.waiting.list(actor, id, { status: 'declined' })).changes,
  }
}

export const actions: Actions = {
  declineAll: formAction(async (event, field) => {
    return { declined: await core.waiting.declineAll(event.locals.actor, (await currentWiki(event)).id, readId(field, 'accountId'), field('reason')) }
  }),
}
