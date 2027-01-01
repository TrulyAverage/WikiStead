import { FONTS, type FontName } from '@wikistead/theme'
import { fontFaces } from '@wikistead/theme/font-files'
import { requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** Every font, for the editor of a theme. Browsers only load those that are on the screen. */
const css = (Object.keys(FONTS) as FontName[]).map((name) => `${fontFaces(name)}\n.font-${name} { font-family: ${FONTS[name].family}; }\n`).join('')

export const GET: RequestHandler = (event) => {
  requireHere(event)
  return new Response(css, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'private, max-age=300' } })
}
