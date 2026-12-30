import { error, redirect, type RequestEvent } from '@sveltejs/kit'
import { type Actor, Problem, safePath, type WikiRef } from '@wikistead/core'
import { config, core, wikiUrl } from './app.ts'

/** Finds out what a host stands for. Returns null for hosts that do not belong to this installation. */
export async function findPlace(host: string): Promise<App.Locals['place'] | null> {
  const base = config.baseUrl.host
  if (host === base) return { kind: 'site' }
  if (config.singleWiki || !host.endsWith(`.${base}`)) return null
  const address = host.slice(0, -base.length - 1)
  if (address === 'files') return { kind: 'files' }
  if (address.includes('.')) return null
  const wiki = /^[a-z0-9-]{1,63}$/.test(address) ? await core.wikis.find(address) : null
  return wiki ? { kind: 'wiki', wiki } : { kind: 'nowhere', address }
}

/** Whether a route may answer here. Routes in no group, such as `/`, decide for themselves. */
export function belongs(routeId: string | null, place: App.Locals['place']): boolean {
  if (routeId?.startsWith('/(site)')) return place.kind === 'site'
  if (routeId?.startsWith('/(wiki)')) return place.kind === 'wiki' || (config.singleWiki && place.kind === 'site')
  return true
}

/** The wiki a request is about. */
export async function currentWiki({ locals }: { locals: App.Locals }): Promise<WikiRef> {
  if (locals.place.kind === 'wiki') return locals.place.wiki
  const wiki = config.singleWiki ? await core.wikis.only() : null
  if (!wiki) throw new Problem('no-wiki', 'There is no wiki at this address.')
  return wiki
}

/** Where to sign in and come back to this screen afterwards. */
export function signInPath({ url, locals }: { url: URL; locals: App.Locals }): string {
  const here = encodeURIComponent(url.pathname + url.search)
  return locals.place.kind === 'wiki' ? `/-/enter?to=${here}` : `/-/sign-in?next=${here}`
}

/** The person asking. Sends everyone else to sign in first. */
export function requireActor(event: { url: URL; locals: App.Locals }): Actor {
  return event.locals.actor ?? redirect(303, signInPath(event))
}

export const nextPath = (event: Pick<RequestEvent, 'url'>, fallback = '/') =>
  event.url.searchParams.has('next') ? safePath(event.url.searchParams.get('next')!) : fallback

/** For routes without a screen, which have no layout to refuse them. */
export function requireHere(event: { route: { id: string | null }; locals: App.Locals }): void {
  if (!belongs(event.route.id, event.locals.place)) error(404, 'There is nothing at this address.')
}

/** Redirects to another host of this installation. The framework refuses that unless it is asked for. */
export const redirectTo = (url: string): never => redirect(303, url, { external: [new URL(url).origin] })

/** Leads to a wiki and signs the person in there on the way. */
export const enterWiki = (address: string): never => (config.singleWiki ? redirect(303, '/') : redirectTo(wikiUrl(address, '/-/enter?to=%2F')))

/**
 * For screens with a token in their address, so that no referrer ever contains it. `no-referrer` would also hide which
 * site a form was sent from, and forms are refused without that.
 */
export const HIDE_TOKEN = { 'referrer-policy': 'strict-origin' }
