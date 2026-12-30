import { core } from '#lib/server/app.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => ({ tags: await core.pages.tags(event.locals.actor, (await currentWiki(event)).id) })
