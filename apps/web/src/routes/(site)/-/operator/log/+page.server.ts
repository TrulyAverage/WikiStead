import { core } from '#lib/server/app.ts'
import { requireOperator } from '#lib/server/operator.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = (event) => core.operator.log(requireOperator(event), { before: event.url.searchParams.get('before') ?? undefined })
