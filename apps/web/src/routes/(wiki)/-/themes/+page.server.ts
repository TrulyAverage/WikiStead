import { coreRegistry, type PageDocument } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'
import { renderDocument } from '@wikistead/render'
import { STARTERS } from '@wikistead/theme'
import { core } from '#lib/server/app.ts'
import { type Fields, formAction, readId } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

const SAMPLE = `:::infobox{title="Info box" color="teal"}
**Kind:** Sample

**Color:** Teal
:::

Text with **bold words** and [a link](/a-page) in it, long enough to show how the lines of a paragraph sit on the page.

:::box{title="A box" color="orange"}
Something to look out for.
:::

| Day | Water |
| - | - |
| Monday | High |
| Tuesday | Low |
`
const sample = (() => {
  const result = parseMarkup(SAMPLE, coreRegistry)
  if (!result.ok) throw new Error('The sample of a theme cannot be read.')
  return renderDocument(result.document as PageDocument, { registry: coreRegistry, pageExists: () => true, resolveFile: () => null }).html.replace(/ id="[^"]*"/g, '')
})()

export const load: PageServerLoad = async (event) => ({
  ...await core.themes.list(requireActor(event), (await currentWiki(event)).id),
  sample, starters: Object.entries(STARTERS).map(([id, { label, description }]) => ({ id, label, description })),
})

const idOf = async (event: RequestEvent) => (await currentWiki(event)).id

/** Saves the choices this person changed. What someone else chose in the meantime stays. */
async function use(event: RequestEvent, field: Fields, data: FormData): Promise<void> {
  const { actor } = event.locals
  const wikiId = await idOf(event)
  const isChanged = (name: string) => field(name) !== field(`was:${name}`)
  if (isChanged('wiki')) await core.themes.choose(actor, wikiId, { category: null, theme: readId(field, 'wiki') })
  for (const name of new Set(data.keys())) {
    if (name.startsWith('category:') && isChanged(name)) await core.themes.choose(actor, wikiId, { category: name.slice('category:'.length), theme: field(name) ? readId(field, name) : null })
  }
}

export const actions: Actions = {
  add: formAction(async (event, field) => {
    const from = field('from')
    const label = STARTERS[from as keyof typeof STARTERS]?.label ?? ''
    await core.themes.add(event.locals.actor, await idOf(event), { from, name: field('name').trim() || label })
    return { text: 'Theme added. Choose below where to use it.' }
  }),
  use: formAction(async (event, field, data) => {
    await use(event, field, data)
    return { text: 'Saved.' }
  }),
  change: formAction(async (event, field) => {
    await core.themes.change(event.locals.actor, await idOf(event), readId(field, 'theme'), { name: field('name'), adminsOnly: field('adminsOnly') === 'on' })
    return { text: 'Theme saved.' }
  }),
  remove: formAction(async (event, field) => {
    await core.themes.remove(event.locals.actor, await idOf(event), readId(field, 'theme'))
    return { text: 'Theme removed.' }
  }),
}
