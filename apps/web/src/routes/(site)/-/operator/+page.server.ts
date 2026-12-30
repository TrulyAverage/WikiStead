import { error } from '@sveltejs/kit'
import { FRONT_PAGE_SIZE } from '@wikistead/core'
import { config, core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async ({ locals: { actor } }) => {
  // Others do not learn that this screen exists.
  if (!actor?.operator) error(404, 'There is nothing at this address.')
  const [pending, frontPage] = await Promise.all([core.operator.pending(actor), core.operator.frontPage(actor)])
  return { pending, frontPage: frontPage.join('\n'), size: FRONT_PAGE_SIZE, host: config.baseUrl.host }
}

export const actions: Actions = {
  approve: formAction(({ locals }, field) => core.operator.approve(locals.actor, readId(field, 'wiki'))),
  decline: formAction(({ locals }, field) => core.operator.decline(locals.actor, readId(field, 'wiki'))),
  frontPage: formAction(({ locals }, field) => core.operator.setFrontPage(locals.actor, field('addresses').split(/[\s,]+/))),
}
