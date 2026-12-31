import { parsePageName, suggestPageName } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { readGroup } from '#lib/server/forms.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { actor } = event.locals
  const { id } = await currentWiki(event)
  const { searchParams } = event.url
  const text = (searchParams.get('q') ?? '').slice(0, 1000)
  const given = searchParams.get('category')
  const category = given === null || given === '*' ? undefined : readGroup(given)
  const number = Number(searchParams.get('page') ?? 1)
  const [found, categories] = await Promise.all([
    core.search.find(actor, id, { text, category, page: number, ip: event.getClientAddress() }), core.pages.categories(actor, id),
  ])
  // Someone may look for a page that is still missing.
  const missing = found.total === 0 && text.trim() ? parsePageName(text) ?? { category: '', name: suggestPageName(text, '') } : null
  const suggestion = missing?.name && (await core.pages.existing(actor, id, [missing])).size === 0 ? missing : null
  return { ...found, text, category, categories, suggestion, number: Math.min(Math.max(1, Number.isInteger(number) ? number : 1), Math.max(1, found.pages)) }
}
