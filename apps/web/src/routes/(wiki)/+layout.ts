import { prepareTheme } from '#lib/look/theme.svelte.ts'
import type { LayoutLoad } from './$types'

export const load: LayoutLoad = async ({ data, fetch }) => {
  await prepareTheme('look' in data ? data.look?.css : null, fetch)
  return data
}
