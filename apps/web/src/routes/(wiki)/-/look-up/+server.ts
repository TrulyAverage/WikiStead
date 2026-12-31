import { json } from '@sveltejs/kit'
import { formatPageName, type PageName, pageOfLink, Problem } from '@wikistead/core'
import type { LookUp } from '@wikistead/editor/visual'
import { core } from '#lib/server/app.ts'
import { currentWiki, requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

const MOST = 100

/** Tells the editor which links lead nowhere and where to find images. Both lists hold names as they stand in the page. */
export const POST: RequestHandler = async (event) => {
  requireHere(event)
  const { links, images } = readNames(await event.request.json().catch(() => null))
  const wanted = new Map<string, PageName>()
  for (const link of links) {
    const page = pageOfLink(link)
    if (page) wanted.set(link, page)
  }
  const found = await core.lookUp(event.locals.actor, (await currentWiki(event)).id, { pages: [...wanted.values()], images })
  const exists = (link: string) => {
    const page = wanted.get(link)
    return page ? found.pages.has(formatPageName(page)) : link.startsWith('/-/')
  }
  return json({ missing: links.filter((link) => !exists(link)), images: Object.fromEntries(found.images) } satisfies LookUp)
}

function readNames(body: unknown): { links: string[]; images: string[] } {
  const { links, images } = (body ?? {}) as Record<string, unknown>
  const valid = (list: unknown): list is string[] => Array.isArray(list) && list.length <= MOST && list.every((name) => typeof name === 'string' && name.isWellFormed() && !name.includes('\0'))
  if (!valid(links) || !valid(images)) throw new Problem('invalid', 'This request cannot be read.')
  return { links, images }
}
