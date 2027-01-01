import { createServer, type Server } from 'node:http'
import { describe } from '@wikistead/core'

export interface StatusOptions {
  baseUrl: URL
  singleWiki: boolean
  /** Whether a wiki has this address, whatever its state. */
  wikiExists(address: string): Promise<boolean>
  /** Whether the database answers. */
  healthy(): Promise<boolean>
  /** How many milliseconds the database may take. */
  patience?: number
}

/**
 * Answers questions of the other programs on the same machine. Visitors must not reach this.
 *
 * `/name?domain=` says whether a name belongs to this installation. The proxy asks before it requests a certificate,
 * because made-up names would use up the number of certificates there can be. `/health` says whether the server works.
 */
export function createStatus({ baseUrl, singleWiki, wikiExists, healthy, patience = 2000 }: StatusOptions): Server {
  const base = baseUrl.hostname

  async function isOurs(domain: string): Promise<boolean> {
    const name = domain.toLowerCase()
    if (name === base) return true
    if (singleWiki || !name.endsWith(`.${base}`)) return false
    const address = name.slice(0, -base.length - 1)
    return address === 'files' || (/^[a-z0-9-]{1,63}$/.test(address) && await wikiExists(address))
  }

  async function answer(method: string, url: string): Promise<number> {
    const { pathname, searchParams } = new URL(`http://status${url}`)
    if (method !== 'GET') return 404
    if (pathname === '/name') return await isOurs(searchParams.get('domain') ?? '') ? 200 : 404
    if (pathname === '/health') {
      let timer: NodeJS.Timeout | undefined
      const late = new Promise<false>((resolve) => { timer = setTimeout(() => resolve(false), patience) })
      return await Promise.race([healthy(), late]).finally(() => clearTimeout(timer)) ? 200 : 503
    }
    return 404
  }

  return createServer((request, response) => {
    answer(request.method ?? '', request.url ?? '/').catch((error) => {
      console.error('A question of the proxy could not be answered:', describe(error))
      return 503
    }).then((status) => response.writeHead(status).end())
  })
}
