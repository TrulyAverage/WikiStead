import { redirect } from '@sveltejs/kit'
import { core } from '#lib/server/app.ts'
import { deleteCookie } from '#lib/server/cookies.ts'
import type { RequestHandler } from './$types'

export const POST: RequestHandler = async ({ locals, cookies }) => {
  if (locals.sessionId) await core.sessions.end(locals.sessionId)
  deleteCookie(cookies, 'session')
  redirect(303, '/')
}
