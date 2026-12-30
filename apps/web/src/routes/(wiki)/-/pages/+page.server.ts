import { parseCategory } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { actor } = event.locals
  const { id } = await currentWiki(event)
  const { searchParams } = event.url
  const text = searchParams.get('category')
  const category = text === null ? undefined : text && (parseCategory(text) ?? text)
  const [list, categories] = await Promise.all([
    core.pages.list(actor, id, { category, after: searchParams.get('after') ?? undefined }), core.pages.categories(actor, id),
  ])
  return { ...list, categories, category }
}
