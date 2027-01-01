import { redirect } from '@sveltejs/kit'
import { safePath } from '@wikistead/core'
import { deleteCookie, setCookie } from '#lib/server/cookies.ts'
import { requireHere } from '#lib/server/place.ts'
import type { RequestHandler } from './$types'

/** Shows a wiki with or without its themes. Cookies belong to one host, so this counts for one wiki. */
export const POST: RequestHandler = async (event) => {
  requireHere(event)
  const data = await event.request.formData()
  if (data.get('plain') === '1') setCookie(event.cookies, 'plain', '1', new Date(Date.now() + 365 * 24 * 60 * 60 * 1000))
  else deleteCookie(event.cookies, 'plain')
  redirect(303, safePath(String(data.get('next') ?? '/')))
}
