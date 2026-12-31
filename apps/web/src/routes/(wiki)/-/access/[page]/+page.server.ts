import { readRules, viewRules } from '#lib/server/access.ts'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { findPageFor } from '#lib/server/pages.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const page = await findPageFor(event, 'access', 'manage')
  const { page: before, category, wiki } = await core.pages.access(event.locals.actor, page.id)
  const home = page.category === '' && page.name === 'home'
  const labels = { view: 'Read', edit: 'Edit', ...(home ? {} : { rename: 'Rename', delete: 'Delete' }), upload: 'Add images' }
  const rules = viewRules(labels, before, (action) => {
    const role = category[action]
    return role ? { from: `in the category ${page.category}`, role } : { from: 'on the wiki', role: wiki[action] }
  })
  return { page, before, rules }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const { before, after } = readRules(field)
    await core.pages.setAccess(event.locals.actor, readId(field, 'pageId'), before, after)
  }),
}
