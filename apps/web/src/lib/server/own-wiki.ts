import { error } from '@sveltejs/kit'
import type { OwnWiki } from '@wikistead/core'
import { core } from './app.ts'
import { requireActor } from './place.ts'

/** The wiki in the address of a screen for owners. For everyone else there is no such screen. */
export async function requireOwnWiki(event: Parameters<typeof requireActor>[0] & { params: { address: string } }): Promise<OwnWiki> {
  const wikis = await core.wikis.mine(requireActor(event))
  return wikis.find(({ address, role }) => address === event.params.address && role === 'owner') ?? error(404, 'There is nothing at this address.')
}
