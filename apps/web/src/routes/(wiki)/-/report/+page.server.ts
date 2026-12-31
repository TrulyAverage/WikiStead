import { error } from '@sveltejs/kit'
import type { ReportSubject } from '@wikistead/core'
import { parsePageName } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

/** What the address says a report is about, and what people call it. */
async function readSubject(event: Pick<RequestEvent, 'url' | 'locals'>): Promise<{ about: ReportSubject; name: string }> {
  const { actor } = event.locals
  const { id } = await currentWiki(event)
  const [page, image, person] = ['page', 'image', 'person'].map((name) => event.url.searchParams.get(name))
  if (page) {
    const address = parsePageName(page)
    const found = address && await core.pages.find(actor, id, address, { published: true })
    if (found?.kind !== 'page') error(404, { message: 'There is no page at this address.', code: 'no-address' })
    return { about: { page: found.page.id }, name: `the page ${found.page.title}` }
  }
  if (image) {
    const file = await core.files.find(actor, id, image)
    return { about: { file: file.id }, name: `the image ${file.name}` }
  }
  if (person) return { about: { person }, name: (await core.people.find(actor, id, person)).person.name }
  return { about: 'wiki', name: 'this wiki' }
}

export const load: PageServerLoad = async (event) => {
  const { about, name } = await readSubject(event)
  return { name, toOperators: about === 'wiki' }
}

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const { about } = await readSubject(event)
    await core.reports.send(event.locals.actor, (await currentWiki(event)).id, { about, text: field('text'), ip: event.getClientAddress() })
    return { sent: true }
  }),
}
