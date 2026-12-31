import { redirect } from '@sveltejs/kit'
import { parsePageName, Problem, type Role } from '@wikistead/core'
import { pagePath } from '#lib/page-path.ts'
import { core } from '#lib/server/app.ts'
import { type Fields, formAction, readId } from '#lib/server/forms.ts'
import { findPageFor } from '#lib/server/pages.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const page = await findPageFor(event, 'rename', 'rename')
  return { page, oldAddresses: await core.pages.oldAddresses(event.locals.actor, page.id) }
}

function readAddress(field: Fields) {
  const address = parsePageName(field('address'))
  if (!address) throw new Problem('invalid', 'Use letters, digits and hyphens, with at most one colon after a category.', { field: 'address' })
  return address
}

export const actions: Actions = {
  rename: formAction(async (event, field) => {
    const to = readAddress(field)
    const { waiting } = await core.pages.rename(event.locals.actor, readId(field, 'pageId'), {
      to, keepRedirect: field('keep') === 'on', summary: field('summary'), viewers: field('viewers') as Role || undefined,
    })
    redirect(303, waiting ? pagePath(parsePageName(event.params.page) ?? to) : pagePath(to))
  }),
  forget: formAction(async (event, field) => {
    await core.pages.removeOldAddress(event.locals.actor, readId(field, 'pageId'), readAddress(field))
  }),
}
