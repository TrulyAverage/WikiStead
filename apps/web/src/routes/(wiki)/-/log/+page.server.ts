import { LOG_GROUPS } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { searchParams } = event.url
  const group = LOG_GROUPS.find((group) => group === searchParams.get('about'))
  const person = searchParams.get('person')?.trim() ?? ''
  return { group, person, ...await core.log.list(requireActor(event), (await currentWiki(event)).id, { group, person, before: searchParams.get('before') ?? undefined }) }
}
