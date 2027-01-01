import { error, redirect } from '@sveltejs/kit'
import { formatPageName, imagesOf } from '@wikistead/core'
import { readNumber } from '#lib/page/revisions.ts'
import { pagePath } from '#lib/page-path.ts'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { findPage, readAddress, render, showLook } from '#lib/server/pages.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

const numberOf = (params: { number: string }) => readNumber(params.number) ?? error(404, { message: 'This page has no such version.', code: 'no-revision' })

export const load: PageServerLoad = async (event) => {
  const { actor } = event.locals
  const number = numberOf(event.params)
  const { document: _, look: __, ...page } = await findPage(event, 'history', `/${event.params.number}`)
  const { document, look, ...revision } = await core.history.read(actor, page.id, number)
  const body = await render(actor, (await currentWiki(event)).id, document)
  event.locals.pageCss = body.css || null
  return { look: showLook(event, 'page', look), page, revision, body, images: imagesOf(document).length > 0 }
}

export const actions: Actions = {
  restore: formAction(async (event, field) => {
    await core.history.restore(event.locals.actor, readId(field, 'pageId'), numberOf(event.params), { summary: field('reason'), base: Number(field('base')) })
    redirect(303, pagePath(readAddress(event, (page) => `/-/history/${formatPageName(page)}/${event.params.number}`)))
  }),
  hide: formAction(async (event, field) => {
    await core.history.hide(event.locals.actor, readId(field, 'pageId'), numberOf(event.params), {
      content: field('content') === 'on', summary: field('summary') === 'on', reason: field('reason'),
    })
  }),
}
