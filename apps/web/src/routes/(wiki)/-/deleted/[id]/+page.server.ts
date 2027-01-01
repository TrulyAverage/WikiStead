import { redirect } from '@sveltejs/kit'
import { parsePageName, Problem, type Role } from '@wikistead/core'
import { pagePath } from '#lib/page-path.ts'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { render, type Rendered, showLook, type Shown } from '#lib/server/pages.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

const idOf = (event: { params: { id: string } }) => {
  try {
    return readId(() => event.params.id, 'id')
  } catch {
    throw new Problem('no-page', 'There is no page here, or you may not see it.')
  }
}

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const page = await core.pages.findDeleted(actor, idOf(event))
  let body: Rendered | null = null
  let shown: Shown | null = null
  try {
    const { document, look } = await core.history.read(actor, page.id, page.revisions)
    body = await render(actor, (await currentWiki(event)).id, document)
    event.locals.pageCss = body.css || null
    shown = showLook(event, 'page', look)
  } catch (problem) {
    if (!(problem instanceof Problem) || problem.code !== 'hidden') throw problem
  }
  return { page, body, look: shown }
}

export const actions: Actions = {
  undelete: formAction(async (event, field) => {
    const to = parsePageName(field('address'))
    if (!to) throw new Problem('invalid', 'Use letters, digits and hyphens, with at most one colon after a category.', { field: 'address' })
    redirect(303, pagePath(await core.pages.undelete(event.locals.actor, idOf(event), to, field('viewers') as Role || undefined)))
  }),
  remove: formAction(async (event, field) => {
    const page = await core.pages.findDeleted(event.locals.actor, idOf(event))
    if (field('title').trim() !== page.title) throw new Problem('invalid', 'This is not the title of the page.', { field: 'title' })
    await core.pages.removeForever(event.locals.actor, page.id)
    redirect(303, '/-/deleted')
  }),
}
