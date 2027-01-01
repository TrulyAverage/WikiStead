import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import { changeLines, entriesOf, readLines } from '#lib/menu-form.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => ({ menu: await core.menu.read(requireActor(event), (await currentWiki(event)).id) })

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const { id } = await currentWiki(event)
    const command = field('do')
    const version = Number(field('version'))
    // Without scripts, every button sends the form and gets it back changed. Nothing is saved.
    if (command && command !== 'usual') return { ...changeLines(readLines(field), command), version }
    await core.menu.save(event.locals.actor, id, command === 'usual' ? null : entriesOf(readLines(field)), version)
    return { saved: true }
  }),
}
