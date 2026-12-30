import { error } from '@sveltejs/kit'
import type { LayoutServerLoad } from './$types'

export const load: LayoutServerLoad = ({ locals }) => {
  if (locals.place.kind === 'nowhere') error(404, { message: 'There is no wiki here yet.', code: 'no-wiki' })
  if (locals.place.kind !== 'site') error(404, 'There is nothing at this address.')
}
