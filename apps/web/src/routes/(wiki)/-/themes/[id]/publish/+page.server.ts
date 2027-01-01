import { redirect } from '@sveltejs/kit'
import { Problem, type ThemeEdit } from '@wikistead/core'
import type { ThemeContent } from '@wikistead/theme'
import { core } from '#lib/server/app.ts'
import { type Fields, formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import { labelOf, withValue } from '#lib/theme/values.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const [edit, { themes }] = await Promise.all([core.themes.review(actor, id, event.params.id), core.themes.list(actor, id)])
  return { ...edit, usedBy: themes.find((theme) => theme.id === event.params.id)!.usedBy }
}

/** Where both people changed a setting, the person has chosen one of the two values. */
function chosenParts({ draft, newer }: ThemeEdit, field: Fields): ThemeContent {
  let { values, css } = newer ?? draft!
  for (const { setting, mine, theirs } of newer?.conflicts ?? []) {
    const keep = field(`keep:${setting}`)
    if (keep !== 'mine' && keep !== 'theirs') throw new Problem('invalid', `Choose a value for “${labelOf(setting)}”.`, { field: `keep:${setting}` })
    const value = keep === 'mine' ? mine : theirs
    if (setting === 'css') css = String(value)
    else values = withValue(values, setting, value)
  }
  return { values, css }
}

/** Reads the draft again, which has to be the one that the person saw on this screen. */
async function readChoice(event: RequestEvent, field: Fields) {
  const { actor } = event.locals
  const { id: wikiId } = await currentWiki(event)
  const edit = await core.themes.edit(actor, wikiId, event.params.id)
  if (!edit.draft || String(edit.draft.saved) !== field('saved') || edit.theme.versionId !== field('base')) {
    throw new Problem('draft-changed', 'The theme changed in the meantime. Look at the changes below again, then publish them.')
  }
  return { actor, wikiId, base: edit.theme.versionId, saved: edit.draft.saved, ...chosenParts(edit, field) }
}

export const actions: Actions = {
  publish: formAction(async (event, field) => {
    const { actor, wikiId, base, values, css } = await readChoice(event, field)
    const { number } = await core.themes.publish(actor, wikiId, event.params.id, { values, css, base, note: field('note') })
    redirect(303, `/-/themes/${event.params.id}/versions?published=${number}`)
  }),
  join: formAction(async (event, field) => {
    const { actor, wikiId, base, saved, values, css } = await readChoice(event, field)
    await core.themes.saveDraft(actor, wikiId, event.params.id, { values, css, base, saved })
    redirect(303, `/-/themes/${event.params.id}`)
  }),
}
