import { core } from '#lib/server/app.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

const LATEST = 10

export const load: PageServerLoad = async (event) => {
  const { actor } = event.locals
  const { id } = await currentWiki(event)
  const profile = await core.people.find(actor, id, event.params.username)
  const { changes, next } = await core.history.changes(actor, id, { person: profile.person.username })
  return { profile, changes: changes.slice(0, LATEST), more: changes.length > LATEST || next !== null }
}
