import { fontsOf, STARTERS, themeCss } from '@wikistead/theme'
import { fontFaces } from '@wikistead/theme/font-files'
import { requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** The finished themes, each for the samples with its class. */
const css = [...new Set(Object.values(STARTERS).flatMap(({ values }) => fontsOf(values)))].map(fontFaces).join('')
  + Object.entries(STARTERS).map(([name, { values }]) => themeCss(values, `sample-${name}`)).join('')

export const GET: RequestHandler = (event) => {
  requireHere(event)
  return new Response(css, { headers: { 'content-type': 'text/css; charset=utf-8' } })
}
