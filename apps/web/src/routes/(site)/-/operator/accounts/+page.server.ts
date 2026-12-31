import { Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { forOperators, requireOperator } from '#lib/server/operator.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireOperator(event)
  const name = event.url.searchParams.get('name') ?? ''
  const account = name.trim() ? await core.operator.findAccount(actor, name).catch((error) => {
    if (error instanceof Problem && error.code === 'no-account') return null
    throw error
  }) : null
  return { name, account }
}

export const actions: Actions = {
  suspend: forOperators(formAction(({ locals }, field) => core.operator.suspendAccount(locals.actor, readId(field, 'account'), field('reason')))),
  resume: forOperators(formAction(({ locals }, field) => core.operator.resumeAccount(locals.actor, readId(field, 'account')))),
}
