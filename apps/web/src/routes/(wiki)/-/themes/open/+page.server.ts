import { redirect } from '@sveltejs/kit'
import { MOST_FILE_BYTES, Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { failure } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import { receive } from '#lib/server/receive.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  await core.themes.mayOpenFile(requireActor(event), (await currentWiki(event)).id)
  return { most: MOST_FILE_BYTES }
}

export const actions: Actions = {
  // The form is read while it arrives, so that a large file does not fill the memory.
  default: async (event) => {
    const actor = requireActor(event)
    const { id: wikiId } = await currentWiki(event)
    let values: Record<string, string> = {}
    let opened: { id: string; renamed: Record<string, string> }
    try {
      const { fields: { name = '' }, path, remove } = await receive(event.request, {
        // The text that comes with the images has room as well.
        person: actor.accountId, what: 'theme file', field: 'file', needed: ['name'], most: MOST_FILE_BYTES + 2_000_000,
        before: () => core.themes.mayOpenFile(actor, wikiId), room: core.transfers.requireSpaceFor,
        async accept(fields) { values = { ...fields } },
      })
      try {
        opened = await core.themes.openFile(actor, wikiId, path, name)
      } finally {
        await remove()
      }
    } catch (error) {
      if (!(error instanceof Problem)) throw error
      return failure(error, 'default', values)
    }
    const renamed = new URLSearchParams(Object.entries(opened.renamed).map(([from, to]) => ['renamed', `${from}/${to}`]))
    redirect(303, `/-/themes/${opened.id}${renamed.size > 0 ? `?${renamed}` : ''}`)
  },
}
