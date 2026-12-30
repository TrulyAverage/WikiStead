import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { deleteCookie, readCookie, setCookie } from '#lib/server/cookies.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** Last step of signing in on a wiki. Without the cookie from the first step, a code from elsewhere does nothing. */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  if (event.locals.actor) redirect(303, '/')
  const wiki = await currentWiki(event)
  const { key, expiresAt, returnTo } = await core.sessions.redeemHandoff({
    code: event.url.searchParams.get('code') ?? '', state: readCookie(event.cookies, 'state') ?? '', wikiId: wiki.id,
  })
  deleteCookie(event.cookies, 'state')
  setCookie(event.cookies, 'session', key, expiresAt)
  redirect(303, returnTo)
}
