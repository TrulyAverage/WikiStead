import { core } from '#lib/server/app.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => ({ blocks: await core.blocks.list(requireActor(event), (await currentWiki(event)).id) })
