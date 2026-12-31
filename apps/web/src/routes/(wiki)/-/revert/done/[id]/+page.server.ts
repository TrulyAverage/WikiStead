import { Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { formAction, UUID } from '#lib/server/forms.ts'
import { shorten } from '#lib/server/moderation.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

function idOf({ params }: Pick<RequestEvent, 'params'>): string {
  if (!UUID.test(params.id)) throw new Problem('no-revert', 'There is no such revert.')
  return params.id
}

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { reverted, left, notUndone, ...revert } = await core.reverts.read(actor, idOf(event))
  const { block } = await core.people.find(actor, (await currentWiki(event)).id, revert.person.username)
  return { revert: { ...revert, reverted: shorten(reverted), left: shorten(left), notUndone: shorten(notUndone) }, blocked: block !== null }
}

export const actions: Actions = {
  default: formAction(async (event, field) => ({ ...await core.reverts.undo(event.locals.actor, idOf(event), { unblock: field('unblock') !== '' }) })),
}
