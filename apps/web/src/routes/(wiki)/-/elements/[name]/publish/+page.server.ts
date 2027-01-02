import { redirect } from '@sveltejs/kit'
import { type ElementEdit, Problem } from '@wikistead/core'
import type { ElementContent, ElementPart } from '@wikistead/elements'
import { core } from '#lib/server/app.ts'
import { PARTS } from '#lib/element/form.ts'
import { preview, together, triedIn } from '#lib/server/element-page.ts'
import { type Fields, formAction } from '#lib/server/forms.ts'
import { openWiki, showBody, showLook } from '#lib/server/pages.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const [{ before, after, shown: _, ...review }, wiki] = await Promise.all([core.elements.review(actor, id, event.params.name), openWiki(event)])
  const tried = triedIn(event.url)
  const views = await Promise.all([before, ...(after ? [after] : [])].map((shown, index) => preview(event, id, shown, tried, index)))
  const sheets = together(views)
  showBody(event, sheets)
  return { ...review, look: showLook(event, 'page', wiki?.look ?? null), before: views[0]!.html, after: views[1]?.html ?? null, sheets, query: event.url.search }
}

/** Where both people changed a part, the person has chosen one of the two. */
function chosenParts({ draft, newer }: ElementEdit, field: Fields): ElementContent {
  const content: ElementContent = newer?.content ?? draft!
  if (!newer) return content
  const take = (part: ElementPart) => {
    const keep = field(`keep:${part}`)
    if (keep !== 'mine' && keep !== 'theirs') throw new Problem('invalid', `Choose one of the two for “${PARTS[part]}”.`, { field: `keep:${part}` })
    return keep === 'theirs' ? { [part]: newer.theirs[part] } : {}
  }
  return Object.assign({ ...content }, ...newer.conflicts.map(take))
}

/** Reads the draft again, which has to be the one that the person saw on this screen. */
async function readChoice(event: RequestEvent, field: Fields) {
  const { actor } = event.locals
  const { id: wikiId } = await currentWiki(event)
  const edit = await core.elements.edit(actor, wikiId, event.params.name)
  if (!edit.draft || String(edit.draft.saved) !== field('saved') || edit.element.versionId !== field('base')) {
    throw new Problem('draft-changed', 'The element changed in the meantime. Look at the changes below again, then publish them.')
  }
  return { actor, wikiId, base: edit.element.versionId, saved: edit.draft.saved, content: chosenParts(edit, field) }
}

export const actions: Actions = {
  publish: formAction(async (event, field) => {
    const { actor, wikiId, base, content } = await readChoice(event, field)
    const { number } = await core.elements.publish(actor, wikiId, event.params.name, { ...content, base, note: field('note') })
    redirect(303, `/-/elements/${event.params.name}/versions?published=${number}`)
  }),
  join: formAction(async (event, field) => {
    const { actor, wikiId, base, saved, content } = await readChoice(event, field)
    await core.elements.saveDraft(actor, wikiId, event.params.name, { ...content, base, saved })
    redirect(303, `/-/elements/${event.params.name}`)
  }),
}
