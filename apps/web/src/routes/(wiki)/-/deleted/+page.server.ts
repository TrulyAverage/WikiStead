import { core } from '#lib/server/app.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => ({ pages: await core.pages.deleted(requireActor(event), (await currentWiki(event)).id) })
