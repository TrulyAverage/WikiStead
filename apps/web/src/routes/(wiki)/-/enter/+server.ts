import { randomBytes } from 'node:crypto'
import { redirect } from '@sveltejs/kit'
import { safePath } from '@wikistead/core'
import { config, siteUrl } from '#lib/server/app.ts'
import { readCookie, setCookie } from '#lib/server/cookies.ts'
import { currentWiki, redirectTo, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

const LIFETIME = 60 * 60 * 1000

/** First step of signing in on a wiki. The cookie proves later that the same browser finishes what it started. */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  const to = safePath(event.url.searchParams.get('to') ?? '/')
  if (event.locals.actor) redirect(303, to)
  if (config.singleWiki) redirect(303, `/-/sign-in?next=${encodeURIComponent(to)}`)
  const { address } = await currentWiki(event)
  // Kept if there is one, so that signing in works from several tabs at once.
  const known = readCookie(event.cookies, 'state')
  const state = known && /^[\w-]{43}$/.test(known) ? known : randomBytes(32).toString('base64url')
  setCookie(event.cookies, 'state', state, new Date(Date.now() + LIFETIME))
  return redirectTo(siteUrl(`/-/authorize?wiki=${address}&state=${state}&to=${encodeURIComponent(to)}`))
}
