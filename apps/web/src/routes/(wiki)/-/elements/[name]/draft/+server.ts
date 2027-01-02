import { json } from '@sveltejs/kit'
import { type ElementDraft, Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { statusOf } from '#lib/server/forms.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** Keeps the draft of an element while someone works on it. */
export const PUT: RequestHandler = async (event) => {
  requireHere(event)
  const input = await event.request.json().catch(() => null) as Partial<ElementDraft> | null
  try {
    return json(await core.elements.saveDraft(event.locals.actor, (await currentWiki(event)).id, event.params.name, { ...input, base: String(input?.base), saved: Number(input?.saved) } as ElementDraft))
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    return json({ code: error.code, message: error.message, details: error.details }, { status: statusOf(error) })
  }
}
