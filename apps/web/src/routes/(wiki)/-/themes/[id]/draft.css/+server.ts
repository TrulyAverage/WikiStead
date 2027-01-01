import { Problem } from '@wikistead/core'
import { themeCss } from '@wikistead/theme'
import { core } from '#lib/server/app.ts'
import { statusOf } from '#lib/server/forms.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** The CSS of someone's own draft, or of the theme if they have none. It changes with every save, so nobody keeps it. */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  try {
    const { draft, theme } = await core.themes.edit(event.locals.actor, (await currentWiki(event)).id, event.params.id)
    return new Response(themeCss(draft?.values ?? theme.values, 'draft'), { headers: { 'content-type': 'text/css; charset=utf-8' } })
  } catch (error) {
    if (error instanceof Problem) return new Response(error.message, { status: statusOf(error), headers: { 'content-type': 'text/plain' } })
    throw error
  }
}
