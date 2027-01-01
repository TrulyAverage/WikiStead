import { json } from '@sveltejs/kit'
import { Problem, type ThemeDraft } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { statusOf } from '#lib/server/forms.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** Keeps the draft of a theme while someone works on it. */
export const PUT: RequestHandler = async (event) => {
  requireHere(event)
  const { actor } = event.locals
  const { id } = await currentWiki(event)
  const input = await event.request.json().catch(() => null) as Partial<ThemeDraft> | null
  try {
    const content = { values: input?.values as ThemeDraft['values'], css: input?.css as string }
    const { saved } = await core.themes.saveDraft(actor, id, event.params.id, { ...content, base: String(input?.base), saved: Number(input?.saved) })
    return json({ saved, ...await core.themes.images(actor, id, content) })
  } catch (error) {
    if (!(error instanceof Problem)) throw error
    return json({ code: error.code, message: error.message, details: error.details }, { status: statusOf(error) })
  }
}
