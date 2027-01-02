import { json } from '@sveltejs/kit'
import { Problem } from '@wikistead/core'
import type { ElementContent } from '@wikistead/elements'
import { core } from '#lib/server/app.ts'
import { preview } from '#lib/server/element-page.ts'
import { statusOf } from '#lib/server/forms.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** Shows an element that is not saved, with the values that someone tries. */
export const POST: RequestHandler = async (event) => {
  requireHere(event)
  const { id } = await currentWiki(event)
  const input = await event.request.json().catch(() => null) as { content?: ElementContent; tried?: Record<string, unknown> } | null
  try {
    const { shown, ...found } = await core.elements.tryOut(event.locals.actor, id, event.params.name, input?.content ?? {} as ElementContent)
    const tried = Object(input?.tried) as Record<string, unknown>
    return json({ ...found, view: shown && await preview(event, id, shown, (name) => (Object.hasOwn(tried, name) ? String(tried[name]).slice(0, 2000) : null)) })
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    return json({ message: error.message }, { status: statusOf(error) })
  }
}
