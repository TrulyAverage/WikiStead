import { redirect } from '@sveltejs/kit'
import type { MemberRole } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { currentWiki } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const { actor } = event.locals
  const { id } = await currentWiki(event)
  const view = await core.wikis.open(actor, id)
  const search = event.url.searchParams.get('search') ?? ''
  const [list, requests, invitations, former] = await Promise.all([
    core.members.list(actor, id, { search, after: event.url.searchParams.get('after') ?? undefined }),
    view.can.moderate ? core.members.requests(actor, id) : [],
    view.can.moderate ? core.members.invitations(actor, id) : [],
    view.role === 'owner' ? core.people.former(actor, id) : [],
  ])
  return { ...list, search, requests, invitations, former, moderates: view.can.moderate, manages: view.can.manage, own: actor?.accountId ?? null }
}

export const actions: Actions = {
  role: formAction(async (event, field) => {
    const account = readId(field, 'account')
    const role = field('role') as MemberRole
    if (role === 'owner') redirect(303, `/-/members/owner?account=${account}`)
    await core.members.setRole(event.locals.actor, (await currentWiki(event)).id, account, role)
    return { username: field('username') }
  }),
  accept: formAction(async (event, field) =>
    core.members.answerRequest(event.locals.actor, (await currentWiki(event)).id, readId(field, 'account'), true)),
  decline: formAction(async (event, field) =>
    core.members.answerRequest(event.locals.actor, (await currentWiki(event)).id, readId(field, 'account'), false)),
  invite: formAction(async (event, field) => {
    const { url, mailed } = await core.members.invite(event.locals.actor, (await currentWiki(event)).id, field('email'))
    return { url, mailed, email: field('email').trim() }
  }),
  former: formAction(async (event) => {
    await core.people.dismissFormer(event.locals.actor, (await currentWiki(event)).id)
  }),
  cancel: formAction(async (event, field) =>
    core.members.cancelInvitation(event.locals.actor, (await currentWiki(event)).id, readId(field, 'invitation'))),
}
