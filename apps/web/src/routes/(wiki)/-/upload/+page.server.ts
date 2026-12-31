import { error, redirect } from '@sveltejs/kit'
import { parsePageName } from '@wikistead/core'
import { config, core } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { openWiki } from '#lib/server/pages.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import { storeUpload, viewPath } from '#lib/server/uploads.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

/** The page the image is for. Null for the whole wiki. */
async function findTarget(event: RequestEvent) {
  const text = event.url.searchParams.get('page')
  if (!text) return null
  const address = parsePageName(text)
  const found = address && await core.pages.find(event.locals.actor, (await currentWiki(event)).id, address)
  if (found?.kind !== 'page') error(404, { message: 'There is no page at this address.', code: 'no-page', details: { mayCreate: false } })
  return found.page
}

export const load: PageServerLoad = async (event) => {
  requireActor(event)
  const page = await findTarget(event)
  if (!(page ? page.can.upload : (await openWiki(event))?.can.upload)) error(403, { message: 'You may not add images here.', code: 'not-allowed' })
  return { page: page && { category: page.category, name: page.name, title: page.title }, limit: config.uploadLimit }
}

export const actions: Actions = {
  default: formAction(async (event, field, data) => {
    const file = await storeUpload(event, field, data, { pageId: (await findTarget(event))?.id ?? null })
    if (field('stay') === 'on') return { file }
    redirect(303, file.waiting ? `/-/waiting/${file.id}` : viewPath(file.name))
  }),
}
