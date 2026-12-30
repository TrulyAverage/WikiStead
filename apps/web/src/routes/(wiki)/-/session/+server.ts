import { redirect } from '@sveltejs/kit'
import { Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { deleteCookie, readCookie, setSession } from '#lib/server/cookies.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** Last step of signing in on a wiki. Without the cookie from the first step, a code from elsewhere does nothing. */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  if (event.locals.actor) redirect(303, '/')
  const wiki = await currentWiki(event)
  const session = await core.sessions.redeemHandoff({
    code: event.url.searchParams.get('code') ?? '', state: readCookie(event.cookies, 'state') ?? '', wikiId: wiki.id,
  }).catch((error) => {
    // Not straight back to the first step, which would go round in circles in browsers that keep no cookies.
    if (error instanceof Problem && error.code === 'link-expired') redirect(303, '/-/retry')
    throw error
  })
  deleteCookie(event.cookies, 'state')
  setSession(event.cookies, session.key)
  redirect(303, session.returnTo)
}
