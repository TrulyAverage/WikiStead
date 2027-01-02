import { createHash, randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks'
import { describe, filesUrl, Problem } from '@wikistead/core'
import { elementAddress, themeAddress } from '#lib/look/theme-address.ts'
import { config, core, start } from '#lib/server/app.ts'
import { deleteCookie, readCookie, setSession } from '#lib/server/cookies.ts'
import { statusOf } from '#lib/server/forms.ts'
import { belongs, findPlace } from '#lib/server/place.ts'

export const init: ServerInit = () => start(process.env)

const FILE_PATH = /^\/-\/files\/(waiting\/)?[0-9a-f]{8}-[0-9a-f-]{27}\//
const plain = (status: number, text: string) => new Response(text, { status, headers: { 'content-type': 'text/plain', 'x-content-type-options': 'nosniff' } })

/** The largest request for some screens, and the largest file. */
const LIMITS: [RegExp, () => { most: number; file?: number }][] = [
  [/\/-\/edit/, () => ({ most: 5_000_000 })],
  // The forms for archives and theme files look after their size themselves, so that the answer can be shown next to the field.
  [/\/-\/(restore|themes\/open)$/, () => ({ most: Infinity })],
  [/\/-\/elements\/\[name\]/, () => ({ most: 1_000_000 })],
  // A theme with the most CSS it can have, written the way forms do.
  [/\/-\/themes\/\[id\]/, () => ({ most: 1_000_000 })],
  [/\/-\/look-up/, () => ({ most: 200_000 })],
  [/\/-\/(upload|files)/, () => ({ most: config.uploadLimit + 1_000_000, file: config.uploadLimit })],
]

/** Refuses requests that are larger than any form on that screen. */
function refuseSize(request: Request, routeId: string | null): Response | null {
  const length = request.headers.get('content-length')
  if (length === null) return request.headers.has('transfer-encoding') ? plain(411, 'This request does not say how large it is.') : null
  const limit = LIMITS.find(([route]) => route.test(routeId ?? ''))?.[1]() ?? { most: 64_000 }
  if (Number(length) <= limit.most) return null
  const shown = limit.file ?? limit.most
  const message = `This is too large. The limit is ${shown >= 1_000_000 ? `${Math.floor(shown / 1_000_000)} MB` : `${shown / 1000} KB`}.`
  if (!request.headers.has('x-sveltekit-action')) return plain(413, message)
  // The form shows this like any other problem. The array is how the framework writes values.
  const data = JSON.stringify([{ action: 1, problem: 2 }, 'default', { code: 3, message: 4, details: 5 }, 'too-large', message, {}])
  return Response.json({ type: 'failure', status: 413, data }, { status: 200 })
}

/** Images. They come without cookies and with a policy that lets them do nothing. */
async function serveFile({ request, url }: { request: Request; url: URL }, path: string): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return plain(405, 'Images can only be read.')
  const file = await core.files.open(path, { until: url.searchParams.get('until') ?? undefined, sign: url.searchParams.get('sign') ?? undefined })
  if (!file) return plain(404, 'Not found')
  if (request.method === 'HEAD') file.stream.destroy()
  return new Response(request.method === 'HEAD' ? null : Readable.toWeb(file.stream) as ReadableStream, {
    headers: {
      'content-type': file.type, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; sandbox",
      'cache-control': file.public ? 'public, max-age=3600' : 'private, max-age=600',
      ...(config.secure ? { 'strict-transport-security': 'max-age=31536000' } : {}),
    },
  })
}

/** The theme comes before the rules of the page, so that what an author chose for one element wins. */
function themeLink({ theme }: App.Locals): string {
  const css = theme.page === undefined ? theme.wiki : theme.page
  return css ? `<link id="theme-css" rel="stylesheet" href="${themeAddress(css)}">` : ''
}

/** Elements come before the theme, so that the theme wins. */
const elementLinks = ({ elementSheets }: App.Locals) => elementSheets.map((sheet) => `<link class="element-css" rel="stylesheet" href="${elementAddress(sheet)}">`).join('')

/** Adds sources to one part of a policy. */
function allow(policy: string, part: string, sources: string[]): string {
  if (sources.length === 0) return policy
  const parts = policy.split(';').map((text) => text.trim()).filter(Boolean)
  const index = parts.findIndex((text) => text.startsWith(`${part} `))
  if (index < 0) parts.push(`${part} 'self' ${sources.join(' ')}`)
  else parts[index] += ` ${sources.join(' ')}`
  return parts.join('; ')
}

export const handle: Handle = async ({ event, resolve }) => {
  const place = await findPlace(event.url.host)
  if (!place) return plain(404, 'Not found')

  if (place.kind === 'files') return serveFile(event, event.url.pathname.slice(1))
  if (config.singleWiki && FILE_PATH.test(event.url.pathname)) return serveFile(event, event.url.pathname.slice('/-/files/'.length))

  // Browsers count wikis of one installation as the same site, so cookies alone do not show where a request came from.
  const { method } = event.request
  if (method !== 'GET' && method !== 'HEAD' && event.request.headers.get('origin') !== event.url.origin) {
    return plain(403, 'This request came from another website.')
  }

  const refused = refuseSize(event.request, event.route.id)
  if (refused) return refused

  event.locals.place = place
  event.locals.pageCss = null
  event.locals.elementSheets = []
  event.locals.elementCss = null
  event.locals.theme = {}
  event.locals.actor = null
  event.locals.sessionId = null
  // Screens show this error themselves. Anything else must not run at all.
  if (!belongs(event.route.id, place) && (method !== 'GET' || event.isDataRequest)) return plain(404, 'Not found')

  const key = readCookie(event.cookies, 'session')
  if (key && place.kind !== 'nowhere') {
    const session = await core.sessions.read(key, place.kind === 'wiki' ? place.wiki.id : null, event.getClientAddress())
    if (session) {
      event.locals.actor = session.actor
      event.locals.sessionId = session.sessionId
      if (session.renewed) setSession(event.cookies, key)
    } else {
      deleteCookie(event.cookies, 'session')
    }
  }

  const css = () => event.locals.pageCss ?? ''
  const response = await resolve(event, { transformPageChunk: ({ html }) => html.replace('</head>', () => `${elementLinks(event.locals)}${event.locals.elementCss ? `<style id="element-css">${event.locals.elementCss}</style>` : ''}${themeLink(event.locals)}${css() ? `<style id="page-css">${css()}</style>` : ''}</head>`) })
  const { headers } = response
  const policy = headers.get('content-security-policy')
  if (policy) {
    const { protocol, host, origin } = config.baseUrl
    const styles = [css(), event.locals.elementCss ?? ''].filter(Boolean).map((text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`)
    // Signing in and joining lead from a form on one of the installation's hosts to another.
    let extended = allow(policy, 'form-action', [origin, ...(config.singleWiki ? [] : [`${protocol}//*.${host}`])])
    extended = allow(extended, 'style-src', styles)
    headers.set('content-security-policy', allow(extended, 'img-src', config.singleWiki ? [origin] : [filesUrl(config).origin]))
  }
  if (!headers.has('referrer-policy')) headers.set('referrer-policy', 'same-origin')
  headers.set('x-content-type-options', 'nosniff')
  // Fonts and the CSS of themes never change under the same address. Images of themes say how long they can be kept.
  if (!/max-age=[1-9]/.test(headers.get('cache-control') ?? '')) headers.set('cache-control', event.locals.actor ? 'private, no-store' : 'private, no-cache')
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
  return { status: 500, message: `Something went wrong on our side. Reference: ${reference}`, reference }
}
