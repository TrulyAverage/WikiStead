import type { PageName } from '@wikistead/core'

export const nameOf = ({ category, name }: PageName) => (category ? `${category}:${name}` : name)

/** Where a page is read. */
export const pagePath = (page: PageName) => (page.category === '' && page.name === 'home' ? '/' : encodeURI(`/${nameOf(page)}`))

/** Address of a screen about a page, such as its history. */
export const toolPath = (tool: string, page: PageName, rest = '') => encodeURI(`/-/${tool}/${nameOf(page)}`) + rest
