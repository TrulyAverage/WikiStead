import { core, wikiUrl } from '#lib/server/app.ts'
import { redirectTo, requireActor, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** Second step of signing in on a wiki. The wiki sends people here, and they go back with a code for it. */
export const GET: RequestHandler = async (event) => {
  requireHere(event)
  requireActor(event)
  const { searchParams } = event.url
  const address = searchParams.get('wiki') ?? ''
  const code = await core.sessions.createHandoff({
    sessionId: event.locals.sessionId!, address, state: searchParams.get('state') ?? '', returnTo: searchParams.get('to') ?? '/',
  })
  return redirectTo(wikiUrl(address, `/-/session?code=${code}`))
}
