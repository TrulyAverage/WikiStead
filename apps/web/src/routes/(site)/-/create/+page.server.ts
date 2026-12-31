import type { PRESETS } from '@wikistead/core'
import { config, core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { enterWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = (event) => {
  requireActor(event)
  return {
    address: event.url.searchParams.get('address') ?? '', host: config.baseUrl.host,
    needsApproval: config.approveWikis && !event.locals.actor!.operator,
  }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const { address } = await core.wikis.create(event.locals.actor, {
      name: field('name'), address: field('address'), preset: field('preset') as keyof typeof PRESETS, license: field('license'),
    })
    enterWiki(address)
  }),
}
