import { error, redirect } from '@sveltejs/kit'
import { Problem } from '@wikistead/core'
import { core } from '#lib/server/app.ts'
import { formAction, readId } from '#lib/server/forms.ts'
import { readBlock, readRange, shorten } from '#lib/server/moderation.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id } = await currentWiki(event)
  const profile = await core.people.find(actor, id, event.params.username)
  if (!profile.mayModerate) error(403, { message: 'You can only do this to people below your own role.', code: 'not-allowed' })
  const { searchParams } = event.url
  const chosen = { name: searchParams.get('range') ?? 'day', from: searchParams.get('from') ?? '', to: searchParams.get('to') ?? '' }
  try {
    const { since, until, ...range } = readRange(searchParams)
    const { reverted, left, ...preview } = await core.reverts.preview(actor, id, profile.accountId, { since, until })
    return { profile, range, wrong: null, preview: { ...preview, reverted: shorten(reverted), left: shorten(left), since, until } }
  } catch (problem) {
    if (!(problem instanceof Problem) || problem.code !== 'invalid') throw problem
    return { profile, range: chosen, wrong: problem.message, preview: null }
  }
}

const readTime = (text: string) => (text ? new Date(text) : null)

export const actions: Actions = {
  default: formAction(async (event, field) => {
    const { id } = await core.reverts.revert(event.locals.actor, (await currentWiki(event)).id, readId(field, 'accountId'), {
      since: readTime(field('since')), until: readTime(field('ending')), ...(field('block') && { block: readBlock(field) }),
    })
    redirect(303, `/-/revert/done/${id}`)
  }),
}
