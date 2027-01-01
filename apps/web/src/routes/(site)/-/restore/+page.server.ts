import { redirect } from '@sveltejs/kit'
import { Problem } from '@wikistead/core'
import { config, core } from '#lib/server/app.ts'
import { failure } from '#lib/server/forms.ts'
import { requireActor } from '#lib/server/place.ts'
import { receive } from '#lib/server/receive.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const restores = await core.transfers.restores(requireActor(event))
  const { searchParams } = event.url
  return {
    name: searchParams.get('name') ?? '', address: searchParams.get('address') ?? '', host: config.baseUrl.host,
    most: core.transfers.mostBytes, restores,
  }
}

export const actions: Actions = {
  // The form is read while it arrives, because an archive can be larger than the memory.
  default: async (event) => {
    const actor = requireActor(event)
    let values: Record<string, string> = {}
    let id: string
    try {
      const { fields: { name = '', address = '' }, path, remove } = await receive(event.request, {
        person: actor.accountId, field: 'archive', needed: config.singleWiki ? ['name'] : ['name', 'address'], most: core.transfers.mostBytes,
        before: () => core.transfers.mayUpload(actor), room: core.transfers.requireSpaceFor,
        async accept(fields) {
          values = { ...fields }
          await core.transfers.mayRestore(actor, { name: '', address: '', ...fields })
        },
      })
      try {
        id = (await core.transfers.restore(actor, { name, address, archive: path })).id
      } finally {
        await remove()
      }
    } catch (error) {
      if (!(error instanceof Problem)) throw error
      return failure(error, 'default', values)
    }
    redirect(303, `/-/restore/${id}`)
  },
}
