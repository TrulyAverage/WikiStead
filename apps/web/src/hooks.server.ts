import { randomBytes } from 'node:crypto'
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks'
import { describe, Problem } from '@wikistead/core'
import { config, core, start } from '#lib/server/app.ts'
import { deleteCookie, readCookie, setCookie } from '#lib/server/cookies.ts'
import { statusOf } from '#lib/server/forms.ts'
import { belongs, findPlace } from '#lib/server/place.ts'

export const init: ServerInit = () => start(process.env)

const plain = (status: number, text: string) => new Response(text, { status, headers: { 'content-type': 'text/plain', 'x-content-type-options': 'nosniff' } })

export const handle: Handle = async ({ event, resolve }) => {
  const place = await findPlace(event.url.host)
  if (!place) return plain(404, 'Not found')

  // Browsers count wikis of one installation as the same site, so cookies alone do not show where a request came from.
  const { method } = event.request
  if (method !== 'GET' && method !== 'HEAD' && event.request.headers.get('origin') !== event.url.origin) {
    return plain(403, 'This request came from another website.')
  }

  event.locals.place = place
  event.locals.actor = null
  event.locals.sessionId = null
  // Screens show this error themselves. Anything else must not run at all.
  if (!belongs(event.route.id, place) && (method !== 'GET' || event.isDataRequest)) return plain(404, 'Not found')

  const key = readCookie(event.cookies, 'session')
  if (key && place.kind !== 'nowhere') {
    const session = await core.sessions.read(key, place.kind === 'wiki' ? place.wiki.id : null)
    if (session) {
      event.locals.actor = session.actor
      event.locals.sessionId = session.sessionId
      if (session.renewed) setCookie(event.cookies, 'session', key, session.expiresAt)
    } else {
      deleteCookie(event.cookies, 'session')
    }
  }

  const response = await resolve(event)
  const { headers } = response
  const policy = headers.get('content-security-policy')
  if (policy) {
    const { protocol, host, origin } = config.baseUrl
    // Signing in and joining lead from a form on one of the installation's hosts to another.
    headers.set('content-security-policy', policy.replace("form-action 'self'", `form-action 'self' ${origin}${config.singleWiki ? '' : ` ${protocol}//*.${host}`}`))
  }
  if (!headers.has('referrer-policy')) headers.set('referrer-policy', 'same-origin')
  headers.set('x-content-type-options', 'nosniff')
  headers.set('cache-control', event.locals.actor ? 'private, no-store' : 'private, no-cache')
  if (config.secure) headers.set('strict-transport-security', 'max-age=31536000')
  return response
}

export const handleError: HandleServerError = ({ error, kind }) => {
  if (error instanceof Problem) {
    return { status: statusOf(error), message: error.message, code: error.code, details: error.details }
  }
  if (kind !== 'unknown') return
  const reference = randomBytes(4).toString('hex')
  console.error(`Reference ${reference}:`, describe(error))
  return { status: 500, message: 'Something went wrong on our side.', reference }
}
