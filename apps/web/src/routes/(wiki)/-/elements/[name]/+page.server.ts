import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { changeFields, queryOf, readElement, readTried } from '#lib/element/form.ts'
import { preview, triedIn } from '#lib/server/element-page.ts'
import { type Fields, formAction } from '#lib/server/forms.ts'
import { openWiki, showBody, showLook } from '#lib/server/pages.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const [{ shown, ...edit }, { files }, wiki] = await Promise.all([core.elements.edit(actor, id, event.params.name), core.files.list(actor, id, {}), openWiki(event)])
  // It has had another name.
  if (edit.element.name !== event.params.name) redirect(302, `/-/elements/${edit.element.name}`)
  const view = shown && await preview(event, id, shown, triedIn(event.url))
  showBody(event, view)
  const open = event.url.searchParams.get('open')
  return {
    ...edit, view, look: showLook(event, 'page', wiki?.look ?? null), names: files.map(({ name }) => name),
    tried: readTried((edit.draft ?? edit.element).fields, triedIn(event.url)), open: open === null ? null : Number(open),
  }
}

/** Saves what the form holds as a draft, after doing what the button says. Returns the address to go on with. */
async function save(event: RequestEvent, field: Fields, screen = ''): Promise<string> {
  const content = readElement(field)
  const { fields, at } = changeFields(content.fields, field('do'))
  const tried = readTried(content.fields, (name) => (field(`has.${name}`) ? field(`v.${name}`) : null))
  await core.elements.saveDraft(event.locals.actor, (await currentWiki(event)).id, event.params.name, { ...content, fields, base: field('base'), saved: Number(field('saved')) })
  const query = new URLSearchParams(queryOf(fields, tried))
  if (at !== null && !screen) query.set('open', String(at))
  return `/-/elements/${event.params.name}${screen}${query.size > 0 ? `?${query}` : ''}${at !== null ? `#field-${at}` : field('do') === 'look' ? '#look' : ''}`
}

export const actions: Actions = {
  save: formAction(async (event, field) => redirect(303, await save(event, field))),
  publish: formAction(async (event, field) => redirect(303, await save(event, field, '/publish'))),
  discard: formAction(async (event) => {
    await core.elements.discardDraft(event.locals.actor, (await currentWiki(event)).id, event.params.name)
    redirect(303, `/-/elements/${event.params.name}`)
  }),
}
