import { config } from '#lib/server/app.ts'
import { requireOperator } from '#lib/server/operator.ts'
import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = (event) => {
  requireOperator(event)
  const { protocol, host } = config.baseUrl
  return { protocol, host, single: config.singleWiki }
}
