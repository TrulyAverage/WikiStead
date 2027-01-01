import { version } from '$app/env'

/** What stands for the controls of a version alone, without its CSS. */
export const controlsOf = (versionId: string) => `${versionId}&controls`

/**
 * Where the style sheet of a theme is. Browsers keep it for a year, and an update of the website can change what a
 * theme produces. `css` is the id of a version, followed by the part of it if that is not everything.
 */
export function themeAddress(css: string): string {
  const [id, part] = css.split('&')
  return `/-/theme/${id}.css?${version}${part ? `&${part}` : ''}`
}
