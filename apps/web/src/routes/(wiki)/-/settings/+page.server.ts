import { ACTIONS, LETTERINGS, PRESETS, rolesFor } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => ({
  settings: await core.wikis.settings(requireActor(event), (await currentWiki(event)).id),
  letterings: LETTERINGS,
  actions: ACTIONS.map((action) => ({ action, roles: rolesFor(action) })),
  presets: PRESETS,
})

export const actions: Actions = {
  default: formAction(async (event, field) => {
    await core.wikis.updateSettings(event.locals.actor, (await currentWiki(event)).id, {
      name: field('name'), description: field('description'), lettering: field('lettering'), license: field('license'), joinPolicy: field('joinPolicy'),
      approvals: field('approvals').trim() === '' ? Number.NaN : Number(field('approvals')),
      permissions: Object.fromEntries(ACTIONS.map((action) => [action, field(action)])), version: Number(field('version')),
    })
  }),
}
