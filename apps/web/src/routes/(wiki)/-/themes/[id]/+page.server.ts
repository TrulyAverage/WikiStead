import { redirect } from '@sveltejs/kit'
import { imageName, Problem } from '@wikistead/core'
import { themeSettings } from '@wikistead/theme'
import { core } from '#lib/server/app.ts'
import { type Fields, formAction } from '#lib/server/forms.ts'
import { openWiki } from '#lib/server/pages.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import { readShown } from '#lib/server/theme-page.ts'
import { backTo, readTheme, valueOf, withValue } from '#lib/theme/values.ts'
import { fixWarning } from '#lib/theme/warnings.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const { searchParams } = event.url
  const [edit, shown, { files }, wiki] = await Promise.all([core.themes.edit(actor, id, event.params.id), readShown(event, id), core.files.list(actor, id, {}), openWiki(event)])
  // Only names of images that the theme really has, because anyone can write an address.
  const renamed = searchParams.getAll('renamed').slice(0, 30).map((text) => text.split('/')).flatMap(([from = '', to = '']) => (edit.images[to] === 'ok' && from === imageName(from) ? [{ from, to }] : []))
  return { ...edit, renamed, shown, show: searchParams.get('show') ?? '', address: searchParams.get('page') ?? '', mayUpload: wiki?.can.upload ?? false, names: files.map(({ name }) => name) }
}

/** Saves what the form holds as a draft. Returns where the screen goes on. */
async function save(event: RequestEvent, field: Fields): Promise<string> {
  const { actor } = event.locals
  const { id: wikiId } = await currentWiki(event)
  const name = field('back')
  const fix = field('fix')
  const { values, wrong } = readTheme(field)
  let next = values
  if (Object.hasOwn(themeSettings, name)) {
    const { theme } = await core.themes.edit(actor, wikiId, event.params.id)
    // A value that is not allowed goes back to what readers see.
    next = withValue(values, name, name in wrong ? valueOf(theme.values, name) : backTo(name, valueOf(values, name), theme.values) ?? valueOf(values, name))
    delete wrong[name]
  }
  if (Object.keys(wrong).length > 0) throw new Problem('invalid', 'Some settings need another value. They are marked below. Nothing is saved yet.', { details: { wrong } })
  await core.themes.saveDraft(actor, wikiId, event.params.id, { values: fix ? fixWarning(next, fix) : next, css: field('css'), base: field('base'), saved: Number(field('saved')) })
  const show = new URLSearchParams(field('show') === 'page' ? { show: 'page', page: field('page').trim() } : field('show') === 'list' ? { show: 'list' } : {})
  return `/-/themes/${event.params.id}${show.size > 0 ? `?${show}` : ''}${name || fix ? `#set-${name || fix}` : ''}`
}

export const actions: Actions = {
  save: formAction(async (event, field) => redirect(303, await save(event, field))),
  publish: formAction(async (event, field) => {
    await save(event, field)
    redirect(303, `/-/themes/${event.params.id}/publish`)
  }),
  discard: formAction(async (event) => {
    await core.themes.discardDraft(event.locals.actor, (await currentWiki(event)).id, event.params.id)
    redirect(303, `/-/themes/${event.params.id}`)
  }),
}
