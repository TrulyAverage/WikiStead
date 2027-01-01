import { error, redirect } from '@sveltejs/kit'
import { formatPageName, parsePageName, Problem } from '@wikistead/core'
import { coreRegistry } from '@wikistead/document'
import { serializeMarkup } from '@wikistead/markup'
import { pagePath, toolPath } from '#lib/page-path.ts'
import { core } from '#lib/server/app.ts'
import { type Draft, missingDescriptions, readDraft, readInput, resolveConflict, showConflict } from '#lib/server/editing.ts'
import { type Fields, formAction, readId, UUID, writeSeen } from '#lib/server/forms.ts'
import { openWiki, readAddress, render, showLook } from '#lib/server/pages.ts'
import { currentWiki, requireActor, signInPath } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

export const load: PageServerLoad = async (event) => {
  const wiki = await openWiki(event)
  const rest = await loadDraft(event)
  const draft = rest.draft ?? event.locals.draft ?? null
  const themes = wiki && await themesFor(event, draft)
  const chosen = themes?.themes.find(({ id }) => id === draft?.theme)
  const look = themes && showLook(event, 'page', chosen ? { css: chosen.versionId, own: chosen.css } : themes.usual.look)
  return { license: (await currentWiki(event)).license, standing: wiki?.standing ?? null, themes, look, ...rest }
}

/** The themes to choose from, and what the page looks like without one of its own. */
async function themesFor(event: RequestEvent, draft: Draft | null) {
  const category = parsePageName(draft?.address || event.params.page || '')?.category ?? ''
  return core.themes.choices(event.locals.actor, (await currentWiki(event)).id, { category, theme: draft?.theme || null })
}

async function loadDraft(event: RequestEvent) {
  const signIn = signInPath(event)
  // The form shows what was sent. Whatever happened to the page or the session since, that text must stay on the screen.
  if (event.request.method === 'POST') return { signIn, draft: null, mayUpload: false }
  const actor = requireActor(event)
  const empty: Draft = { pageId: '', base: '', own: '', address: '', title: '', text: '', tags: '', theme: '', summary: '' }
  if (event.params.page === undefined) {
    const wiki = await core.wikis.open(actor, (await currentWiki(event)).id)
    if (!wiki.can.create && !wiki.block) error(403, { message: 'You may not create pages on this wiki.', code: 'not-allowed' })
    return { signIn, draft: empty, mayUpload: wiki.can.upload }
  }

  const address = readAddress(event, (page) => toolPath('edit', page))
  const declined = event.url.searchParams.get('declined')
  if (declined && UUID.test(declined)) {
    const change = await core.waiting.read(actor, declined)
    if (change.own && change.content) {
      const { title, tags, theme, document } = change.content
      return {
        signIn, mayUpload: (await openWiki(event))?.can.upload ?? false,
        draft: {
          pageId: change.page?.id ?? '', base: String(change.base ?? ''), own: writeSeen(change), address: formatPageName(change.to ?? change.page!), title,
          text: serializeMarkup(document, coreRegistry), tags: tags.join(', '), theme: theme ?? '', summary: change.summary,
        },
      }
    }
  }
  const found = await core.pages.find(actor, (await currentWiki(event)).id, address)
  if (found.kind === 'redirect') redirect(302, toolPath('edit', found.to))
  if (found.kind === 'waiting') {
    const { title, tags, theme, document, ...change } = found.change
    return {
      signIn, mayUpload: (await openWiki(event))?.can.upload ?? false,
      draft: { ...empty, own: writeSeen(change), address: formatPageName(address), title, text: serializeMarkup(document, coreRegistry), tags: tags.join(', '), theme: theme ?? '' },
    }
  }
  if (found.kind === 'missing') {
    if (!found.mayCreate && !await isBlocked(event)) error(404, { message: 'There is no page at this address yet.', code: 'no-page', details: { mayCreate: false, page: formatPageName(address) } })
    const words = address.name.replaceAll('-', ' ')
    return { signIn, draft: { ...empty, address: formatPageName(address), title: words.charAt(0).toUpperCase() + words.slice(1) }, mayUpload: (await openWiki(event))?.can.upload ?? false }
  }
  const { page } = found
  if (!page.can.edit && !await isBlocked(event)) error(403, { message: 'You may not edit this page.', code: 'not-allowed' })
  const own = page.waiting.find(({ kind }) => kind === 'edit')
  const draft = { ...empty, pageId: page.id, base: String(own?.base ?? page.revision), own: own ? writeSeen(own) : '', address: formatPageName(address), title: page.title, text: serializeMarkup(page.document, coreRegistry), tags: page.tags.join(', '), theme: page.theme ?? '' }
  return { signIn, draft, mayUpload: page.can.upload }
}

/** Someone who was blocked while writing can still open the screen, because their browser keeps the text for it. */
const isBlocked = async (event: RequestEvent) => core.wikis.open(event.locals.actor, (await currentWiki(event)).id)
  .then(({ block }) => block !== null, (problem) => problem instanceof Problem && problem.code === 'blocked')

const save = async (event: RequestEvent, field: Fields) => {
  const { actor } = event.locals
  const draft = event.locals.draft = readDraft(field)
  const input = await readInput(event, draft)
  if (!draft.pageId) {
    const address = parsePageName(draft.address)
    if (!address) throw new Problem('invalid', 'Use letters, digits and hyphens, with at most one colon after a category.', { field: 'address' })
    const { waiting, ...page } = await core.pages.create(actor, (await currentWiki(event)).id, address, input)
    redirect(303, waiting ? `/-/waiting/${page.id}` : pagePath(page))
  }
  try {
    const { page, revision, merged, waiting } = await core.pages.save(actor, readId(field, 'pageId'), { ...input, base: Number(draft.base) })
    redirect(303, pagePath(page) + (merged && !waiting ? `?merged=${Number(draft.base)}-${revision}` : ''))
  } catch (problem) {
    if (!(problem instanceof Problem) || problem.code !== 'conflict') throw problem
    const conflict = await showConflict(event, problem.details)
    event.locals.pageCss = conflict.css || null
    throw new Problem('conflict', problem.message, { details: { conflict } })
  }
}

export const actions: Actions = {
  save: formAction(save),

  preview: formAction(async (event, field) => {
    const draft = event.locals.draft = readDraft(field)
    const { document, title } = await readInput(event, draft)
    const { html, css } = await render(event.locals.actor, (await currentWiki(event)).id, document)
    event.locals.pageCss = css || null
    return { values: draft, preview: { html, css, title, undescribed: missingDescriptions(document) } }
  }),

  resolve: formAction(async (event, field) => ({ values: event.locals.draft = { ...readDraft(field), ...resolveConflict(field) }, resolved: true })),
}
