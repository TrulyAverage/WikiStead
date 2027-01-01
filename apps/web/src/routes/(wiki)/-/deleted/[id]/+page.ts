import { prepareTheme } from '#lib/look/theme.svelte.ts'
import type { PageLoad } from './$types'

export const load: PageLoad = async ({ data, fetch }) => {
  await prepareTheme('look' in data ? data.look?.css : null, fetch)
  return data
}
