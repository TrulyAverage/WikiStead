import { core, wikiUrl } from '#lib/server/app.ts'
import { formAction } from '#lib/server/forms.ts'
import { requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const [details, sessions, wikis] = await Promise.all([
    core.accounts.details(actor), core.sessions.list(actor), core.wikis.mine(actor),
  ])
  return {
    details,
    sessions: sessions.map((session) => ({ ...session, here: session.id === event.locals.sessionId })),
    wikis: wikis.map((wiki) => ({ ...wiki, url: wikiUrl(wiki.address) })),
    message: ['welcome', 'mail-failed', 'confirmed'].find((name) => event.url.searchParams.has(name)) ?? null,
  }
}

export const actions: Actions = {
  resend: formAction(async (event) => {
    await core.accounts.resendVerification(requireActor(event))
  }),
  email: formAction(async (event, field) => {
    await core.accounts.changeEmail(requireActor(event), field('current'), field('email'))
    return { email: field('email') }
  }),
  password: formAction(async (event, field) => {
    await core.accounts.changePassword(requireActor(event), event.locals.sessionId!, field('current'), field('password'))
  }),
  others: formAction(async (event) => {
    await core.sessions.endOthers(requireActor(event), event.locals.sessionId!)
  }),
}
