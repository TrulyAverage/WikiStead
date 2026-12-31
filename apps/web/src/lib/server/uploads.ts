import type { RequestEvent } from '@sveltejs/kit'
import { type FileView, Problem } from '@wikistead/core'
import { core } from './app.ts'
import type { Fields } from './forms.ts'
import { currentWiki } from './place.ts'

/** Stores the image a form contains. */
export async function storeUpload(event: RequestEvent, field: Fields, data: FormData, more: { pageId: string | null; name?: string; replace?: boolean }): Promise<FileView & { waiting: boolean }> {
  const file = data.get('file')
  if (!(file instanceof File) || file.size === 0) throw new Problem('invalid', 'Choose a file.', { field: 'file' })
  return core.files.upload(event.locals.actor, (await currentWiki(event)).id, {
    pageId: more.pageId, name: more.name || field('name').trim() || file.name, description: field('description'),
    data: Buffer.from(await file.arrayBuffer()), replace: more.replace ?? field('replace') === 'on',
  })
}

export const viewPath = (name: string) => `/-/files/view/${encodeURIComponent(name)}`
