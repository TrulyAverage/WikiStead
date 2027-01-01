import { MOST_FILE_BYTES } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => ({
  file: await core.themes.describeFile(requireActor(event), (await currentWiki(event)).id, event.params.id), id: event.params.id, most: MOST_FILE_BYTES,
})
