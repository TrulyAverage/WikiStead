import { parseCategory, Problem } from '@wikistead/core'
import { ACTION_NAMES } from '#lib/roles.ts'
import { readRules, viewRules } from '#lib/server/access.ts'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

const categoryOf = ({ url }: RequestEvent) => parseCategory(url.searchParams.get('category') ?? '')

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const category = categoryOf(event)
  const { category: before, wiki } = await core.pages.categoryAccess(actor, id, category ?? '')
  const labels = Object.fromEntries((['view', 'create', 'edit', 'rename', 'delete', 'upload'] as const)
    .map((action) => [action, action === 'view' ? 'Read pages' : ACTION_NAMES[action].label]))
  return {
    category, before, asked: event.url.searchParams.get('category'),
    rules: category ? viewRules(labels, before, (action) => ({ from: 'on the wiki', role: wiki[action] })) : [],
    categories: category ? [] : (await core.pages.categories(actor, id)).map(({ name }) => name).filter(Boolean),
  }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const category = categoryOf(event)
    if (!category) throw new Problem('invalid', 'Choose a category.')
    const { before, after } = readRules(field)
    await core.pages.setCategoryAccess(event.locals.actor, (await currentWiki(event)).id, category, before, after)
  }),
}
