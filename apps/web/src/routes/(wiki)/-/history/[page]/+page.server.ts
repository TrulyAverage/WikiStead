import { core } from '#lib/server/app.ts'
import { findPage } from '#lib/server/pages.ts'
import { readNumber } from '#lib/page/revisions.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { document: _, ...page } = await findPage(event, 'history')
  return { page, ...await core.history.list(event.locals.actor, page.id, readNumber(event.url.searchParams.get('before')) ?? undefined) }
}
