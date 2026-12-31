import { Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { forOperators, requireOperator } from '#lib/server/operator.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireOperator(event)
  const address = event.url.searchParams.get('address') ?? ''
  const wiki = address.trim() ? await core.operator.findWiki(actor, address).catch((error) => {
    if (error instanceof Problem && error.code === 'no-wiki') return null
    throw error
  }) : null
  return { address, found: wiki }
}

export const actions: Actions = {
  suspend: forOperators(formAction(({ locals }, field) => core.operator.suspendWiki(locals.actor, readId(field, 'wiki'), field('reason')))),
  resume: forOperators(formAction(({ locals }, field) => core.operator.resumeWiki(locals.actor, readId(field, 'wiki')))),
}
