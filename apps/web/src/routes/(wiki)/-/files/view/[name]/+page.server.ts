import { redirect } from '@sveltejs/kit'
import { imageMarkup } from '@wikistead/markup'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { currentWiki } from '#lib/server/place.ts'
import { storeUpload, viewPath } from '#lib/server/uploads.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { actor } = event.locals
  const file = await core.files.find(actor, (await currentWiki(event)).id, event.params.name)
  if (file.name !== event.params.name) redirect(308, viewPath(file.name))
  return { file, versions: await core.files.versions(actor, file.id), markup: imageMarkup(file.name, file.description) }
}

export const actions: Actions = {
  replace: formAction(async (event, field, data) => {
    const file = await core.files.find(event.locals.actor, (await currentWiki(event)).id, event.params.name)
    const replaced = await storeUpload(event, field, data, { pageId: file.page?.id ?? null, name: file.name, replace: true })
    if (replaced.waiting) redirect(303, `/-/waiting/${replaced.id}`)
    // A picture of another kind gets another ending, and with it a name of its own.
    if (replaced.name !== file.name) redirect(303, viewPath(replaced.name))
  }),
  restore: formAction(async (event, field) => {
    await core.files.restore(event.locals.actor, readId(field, 'fileId'), Number(field('number')))
  }),
  delete: formAction(async (event, field) => {
    await core.files.delete(event.locals.actor, readId(field, 'fileId'))
    redirect(303, '/-/files')
  }),
}
