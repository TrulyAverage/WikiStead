import { parseCategory } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { actor } = event.locals
  const { id } = await currentWiki(event)
  const { searchParams } = event.url
  const text = searchParams.get('category') ?? '*'
  const category = text === '*' ? undefined : text && (parseCategory(text) ?? text)
  const person = searchParams.get('person')?.trim() ?? ''
  const state = (['waiting', 'approved', 'direct'] as const).find((state) => state === searchParams.get('approval'))
  const [list, categories] = await Promise.all([
    core.history.changes(actor, id, { person: person || undefined, category, state, before: searchParams.get('before') ?? undefined }),
    core.pages.categories(actor, id),
  ])
  return { ...list, categories, category, person, state }
}
