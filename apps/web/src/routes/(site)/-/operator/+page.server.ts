import { FRONT_PAGE_SIZE } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { forOperators, requireOperator } from '#lib/server/operator.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireOperator(event)
  const [pending, frontPage] = await Promise.all([core.operator.pending(actor), core.operator.frontPage(actor)])
  return { pending, frontPage: frontPage.join('\n'), size: FRONT_PAGE_SIZE }
}

export const actions: Actions = {
  approve: forOperators(formAction(({ locals }, field) => core.operator.approve(locals.actor, readId(field, 'wiki')))),
  decline: forOperators(formAction(({ locals }, field) => core.operator.decline(locals.actor, readId(field, 'wiki')))),
  frontPage: forOperators(formAction(({ locals }, field) => core.operator.setFrontPage(locals.actor, field('addresses').split(/[\s,]+/)))),
}
