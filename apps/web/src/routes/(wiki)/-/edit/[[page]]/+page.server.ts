import { error, redirect } from '@sveltejs/kit'
import { formatPageName, parsePageName, Problem } from '@wikistead/core'
import { pagePath, toolPath } from '#lib/page-path.ts'
import { core } from '#lib/server/app.ts'
import { type Draft, missingDescriptions, readDraft, readInput, resolveConflict, showConflict } from '#lib/server/editing.ts'
import { type Fields, formAction, readId } from '#lib/server/forms.ts'
import { openWiki, readAddress, render } from '#lib/server/pages.ts'
import { currentWiki, requireActor, signInPath } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

export const load: PageServerLoad = async (event) => ({ license: (await currentWiki(event)).license, ...await loadDraft(event) })

async function loadDraft(event: RequestEvent) {
  const signIn = signInPath(event)
  // The form shows what was sent. Whatever happened to the page or the session since, that text must stay on the screen.
  if (event.request.method === 'POST') return { signIn, draft: null, mayUpload: false }
  const actor = requireActor(event)
  const empty: Draft = { pageId: '', base: '', address: '', title: '', text: '', tags: '', summary: '' }
  if (event.params.page === undefined) {
    const wiki = await core.wikis.open(actor, (await currentWiki(event)).id)
    if (!wiki.can.create) error(403, { message: 'You may not create pages on this wiki.', code: 'not-allowed' })
    return { signIn, draft: empty, mayUpload: wiki.can.upload }
  }

  const address = readAddress(event, (page) => toolPath('edit', page))
  const found = await core.pages.find(actor, (await currentWiki(event)).id, address)
  if (found.kind === 'redirect') redirect(302, toolPath('edit', found.to))
  if (found.kind === 'missing') {
    if (!found.mayCreate) error(404, { message: 'There is no page at this address yet.', code: 'no-page', details: { mayCreate: false, page: formatPageName(address) } })
    const words = address.name.replaceAll('-', ' ')
    return { signIn, draft: { ...empty, address: formatPageName(address), title: words.charAt(0).toUpperCase() + words.slice(1) }, mayUpload: (await openWiki(event))?.can.upload ?? false }
  }
  const { page } = found
  if (!page.can.edit) error(403, { message: 'You may not edit this page.', code: 'not-allowed' })
  const text = await core.pages.markup(actor, page.id)
  // Someone may have saved between the two reads. An older base only means that both versions are merged.
  const draft = { ...empty, pageId: page.id, base: String(page.revision), address: formatPageName(address), title: page.title, text, tags: page.tags.join(', ') }
  return { signIn, draft, mayUpload: page.can.upload }
}

const save = async (event: RequestEvent, field: Fields) => {
  const { actor } = event.locals
  const draft = readDraft(field)
  const input = await readInput(event, draft)
  if (!draft.pageId) {
    const address = parsePageName(draft.address)
    if (!address) throw new Problem('invalid', 'Use letters, digits and hyphens, with at most one colon after a category.', { field: 'address' })
    redirect(303, pagePath(await core.pages.create(actor, (await currentWiki(event)).id, address, input)))
  }
  try {
    const { page, revision, merged } = await core.pages.save(actor, readId(field, 'pageId'), { ...input, base: Number(draft.base) })
    redirect(303, pagePath(page) + (merged ? `?merged=${Number(draft.base)}-${revision}` : ''))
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
    const draft = readDraft(field)
    const { document, title } = await readInput(event, draft)
    const { html, css } = await render(event.locals.actor, (await currentWiki(event)).id, document)
    event.locals.pageCss = css || null
    return { values: draft, preview: { html, css, title, undescribed: missingDescriptions(document) } }
  }),

  resolve: formAction(async (_, field) => ({ values: { ...readDraft(field), ...resolveConflict(field) }, resolved: true })),
}
