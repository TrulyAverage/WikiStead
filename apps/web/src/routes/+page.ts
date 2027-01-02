import { prepareElements } from '#lib/look/elements.ts'
import { prepareTheme } from '#lib/look/theme.svelte.ts'
import type { PageLoad } from './$types'

export const load: PageLoad = async ({ data, fetch }) => {
  await Promise.all([prepareTheme('look' in data ? data.look?.css : null, fetch), prepareElements('body' in data && !data.look?.plain ? data.body?.sheets : [], fetch)])
  return data
}
