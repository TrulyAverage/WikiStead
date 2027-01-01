import { error } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import { bringBack, everything } from '#lib/server/theme-page.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const number = /^\d{1,9}$/.test(event.params.number) ? Number(event.params.number) : 0
  const [{ theme }, { versions }] = await Promise.all([core.themes.edit(actor, id, event.params.id), core.themes.versions(actor, id, event.params.id, { before: number + 1 })])
  const version = versions[0]
  if (version?.number !== number) error(404, { message: 'There is no such version of this theme.', code: 'no-version' })
  const css = version.css ? await core.themes.versionCss(actor, id, event.params.id, number) : ''
  event.locals.pageCss = everything.css || null
  return { theme, version, css, shown: everything }
}

export const actions: Actions = { default: bringBack }
