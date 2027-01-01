import { core } from '#lib/server/app.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import { bringBack } from '#lib/server/theme-page.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const number = (name: string) => Number(event.url.searchParams.get(name)) || undefined
  const [{ theme }, { versions, more }] = await Promise.all([
    core.themes.edit(actor, id, event.params.id), core.themes.versions(actor, id, event.params.id, { before: number('before') }),
  ])
  return { theme, versions, more, published: number('published') === theme.number }
}

export const actions: Actions = { default: bringBack }
