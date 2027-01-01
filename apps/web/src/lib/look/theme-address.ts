import { version } from '$app/env'

/** Where the CSS of a theme is. Browsers keep it for a year, and an update of the website can change what a theme produces. */
export const themeAddress = (css: string) => `/-/theme/${css}.css?${version}`
