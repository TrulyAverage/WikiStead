import { core } from '#lib/server/app.ts'
import { formAction, UUID } from '#lib/server/forms.ts'
import { forOperators, requireOperator } from '#lib/server/operator.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { searchParams } = event.url
  const settled = searchParams.has('settled')
  return { settled, ...await core.operator.reports(requireOperator(event), { settled, before: searchParams.get('before') ?? undefined }) }
}

export const actions: Actions = {
  settle: forOperators(formAction(async ({ locals }, field, data) => {
    const ids = data.getAll('report').filter((id): id is string => typeof id === 'string' && UUID.test(id))
    await core.operator.settleReports(locals.actor, ids, field('note'))
  })),
}
