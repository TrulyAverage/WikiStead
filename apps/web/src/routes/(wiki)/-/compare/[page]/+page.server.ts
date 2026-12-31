import { error } from '@sveltejs/kit'
import { readNumber } from '#lib/page/revisions.ts'
import { core } from '#lib/server/app.ts'
import { findPage } from '#lib/server/pages.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { document: _, ...page } = await findPage(event, 'compare')
  const [from, to] = [readNumber(event.url.searchParams.get('from')), readNumber(event.url.searchParams.get('to'))]
  if (!from || !to) error(404, { message: 'Choose two versions in the history of this page.', code: 'no-revision' })
  return { page, from, to, comparison: await core.history.compare(event.locals.actor, page.id, from, to) }
}
