import { error, redirect, type RequestEvent } from '@sveltejs/kit'
import {
  excerptOf, formatPageName, imagesOf, linksOf, type PageName, pageOfLink, parsePageName, Problem, type WikiView,
} from '@wikistead/core'
import type { PageDocument } from '@wikistead/document'
import { fillElements, namesIn, shownRegistry, type Template } from '@wikistead/elements'
import { renderDocument } from '@wikistead/render'
import type { Logo } from '@wikistead/theme'
import { controlsOf } from '#lib/look/theme-address.ts'
import { pagePath, toolPath } from '#lib/page-path.ts'
import { core } from './app.ts'
import { readCookie } from './cookies.ts'
import { currentWiki, requireActor } from './place.ts'

/** How the look of a wiki or a page reaches its screen. */
export interface Shown {
  /** The version of the theme and which part of it, for `themeAddress`. Null if it needs no CSS. */
  css: string | null
  /** Whether CSS that someone wrote counts here. */
  own: boolean
  plain: boolean
  logo: Logo | null
}

/** Makes the answer bring the style sheet of a theme, unless this person turned themes off. CSS that someone wrote only counts on pages. */
export function showLook(event: Pick<RequestEvent, 'locals' | 'cookies'>, of: 'page' | 'wiki', look: { css: string | null; own: boolean; logo?: Logo | null } | null): Shown | null {
  if (!look) return null
  const plain = readCookie(event.cookies, 'plain') !== undefined
  const own = look.own && of === 'page'
  // Browsers keep the whole sheet for a year, so without its CSS a version needs another address.
  const css = look.css && !own ? controlsOf(look.css) : look.css
  event.locals.theme[of] = plain ? null : css
  return { css, own, plain, logo: plain ? null : look.logo ?? null }
}

export interface Rendered {
  html: string
  css: string
  /** The style sheets of the elements on it that the wiki made itself, for `elementAddress`. */
  sheets: string[]
}

/**
 * Renders a page as this person sees it: links and images they may not see look as if they did not exist. The options
 * say which waiting images to show, as in `files.resolve`. `own` is an element that is not published.
 */
export async function render(event: Pick<RequestEvent, 'locals' | 'cookies'>, wikiId: string, document: PageDocument, { own, ...options }: { published?: boolean; change?: string; own?: Template } = {}): Promise<Rendered> {
  const { actor } = event.locals
  const names = [...namesIn(document), ...(own ? namesIn(own.document) : [])].filter((name) => name !== own?.name)
  const known = names.length > 0 ? await core.elements.named(wikiId, names) : () => null
  const find = (name: string) => (name === own?.name ? own : known(name))
  const filled = fillElements(document, find)
  const [pages, images] = await Promise.all([
    core.pages.existing(actor, wikiId, linksOf(filled)), core.files.resolve(actor, wikiId, imagesOf(filled), options),
  ])
  const { html, css } = renderDocument(filled, {
    registry: shownRegistry,
    pageExists(path) {
      const page = pageOfLink(encodeURI(path))
      return page ? pages.has(formatPageName(page)) : /^\/-\//.test(path)
    },
    resolveFile: (name) => images.get(name) ?? null,
  })
  const used = names.length > 0 ? namesIn(filled).filter((name) => name !== own?.name).map(known) : []
  return { html, css, sheets: [...new Set(used.flatMap((element) => (element?.css ? `${element.versionId}&${element.name}` : [])))] }
}

/** Makes the answer bring what a rendered page needs. */
export function showBody(event: Pick<RequestEvent, 'locals' | 'cookies'>, body: Omit<Rendered, 'html'> & { own?: string } | null): void {
  event.locals.elementCss = body?.own || null
  event.locals.pageCss = body?.css || null
  event.locals.elementSheets = readCookie(event.cookies, 'plain') === undefined ? body?.sheets ?? [] : []
}

/** Reads the address of a page from the address of a screen. Other spellings lead to the right one. */
export function readAddress(event: Pick<RequestEvent, 'url' | 'params'>, pathOf: (page: PageName) => string): PageName {
  const text = event.params.page ?? ''
  const page = parsePageName(text)
  if (!page) error(404, { message: 'This cannot be the address of a page.', code: 'no-address' })
  const right = pathOf(page)
  if (formatPageName(page) !== text || (right === '/' && event.url.pathname !== '/')) redirect(308, right + event.url.search)
  return page
}

/** What the screen for reading a page shows. */
export async function readPage(event: RequestEvent, address: PageName) {
  const { actor } = event.locals
  const { id } = await currentWiki(event)
  const published = event.url.searchParams.has('published')
  const found = await core.pages.find(actor, id, address, { published })
  if (found.kind === 'redirect') redirect(302, pagePath(found.to))
  if (found.kind === 'waiting') redirect(302, `/-/waiting/${found.change.id}`)
  if (found.kind === 'missing') {
    error(404, { message: 'There is no page at this address yet.', code: 'no-page', details: { mayCreate: found.mayCreate, page: formatPageName(address) } })
  }
  const { document, look, ...page } = found.page
  const body = await render(event, id, document, { published })
  showBody(event, body)
  return { reading: true, look: showLook(event, 'page', look), page, body, excerpt: excerptOf(document, 200), merged: await readMerge(event, page.id) }
}

/** Who else changed the page while someone wrote. Known from the address that saving leads to. */
async function readMerge(event: RequestEvent, pageId: string): Promise<{ names: string[]; from: number; to: number } | null> {
  const [, base, to] = /^(\d{1,8})-(\d{1,8})$/.exec(event.url.searchParams.get('merged') ?? '')?.map(Number) ?? []
  if (!base || !to || !event.locals.actor) return null
  const { revisions } = await core.history.list(event.locals.actor, pageId, to)
  const others = revisions.filter(({ number }) => number > base)
  return others.length > 0 ? { names: [...new Set(others.map(({ author }) => author.name))], from: to - 1, to } : null
}

/** Finds the page a screen is about. Its former addresses work too. `rest` is what follows the page in the address. */
export async function findPage(event: RequestEvent, tool: string, rest = '') {
  const address = readAddress(event, (page) => toolPath(tool, page, rest))
  const { id } = await currentWiki(event)
  const found = await core.pages.find(event.locals.actor, id, address, { published: true })
  if (found.kind === 'waiting') redirect(302, `/-/waiting/${found.change.id}`)
  if (found.kind === 'redirect') redirect(302, toolPath(tool, found.to, rest) + event.url.search)
  if (found.kind === 'missing') error(404, { message: 'There is no page at this address.', code: 'no-page', details: { mayCreate: found.mayCreate, page: formatPageName(address) } })
  return found.page
}

/** The same for a tool that only some people may use. Visitors are sent to sign in first. */
export async function findPageFor(event: RequestEvent, tool: string, action: 'rename' | 'delete' | 'manage') {
  requireActor(event)
  const { document: _, ...page } = await findPage(event, tool)
  if (!page.can[action]) error(403, { message: 'You may not do this.', code: 'not-allowed' })
  return page
}

/** The wiki around a page. Null if this person may not read the wiki, although they may read the page or leave the wiki. */
export async function openWiki(event: Pick<RequestEvent, 'locals'>): Promise<WikiView | null> {
  const { id } = await currentWiki(event)
  try {
    return await core.wikis.open(event.locals.actor, id)
  } catch (problem) {
    if (problem instanceof Problem && ['private', 'blocked'].includes(problem.code)) return null
    throw problem
  }
}

/** The numbers in the menu for moderators. Null for everyone else. */
export const countsFor = async (event: Pick<RequestEvent, 'locals'>, wiki: WikiView | null) =>
  (wiki?.can.moderate ? core.moderation.counts(event.locals.actor, wiki.id) : null)
