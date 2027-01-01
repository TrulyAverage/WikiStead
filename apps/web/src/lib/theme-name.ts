import type { ThemeRef } from '@wikistead/core'

/** What to call the theme of a page. */
export const nameOfTheme = ({ id, name }: ThemeRef): string => name ?? (id ? 'one that is not here any more' : 'none of its own')
