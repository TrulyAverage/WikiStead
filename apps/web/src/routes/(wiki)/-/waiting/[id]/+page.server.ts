import { redirect } from '@sveltejs/kit'
import { type Author, type PickedPart, Problem, type Role } from '@wikistead/core'
import { pagePath } from '#lib/page-path.ts'
import { core } from '#lib/server/app.ts'
import { showConflict } from '#lib/server/editing.ts'
import { type Fields, formAction, readSeen, UUID } from '#lib/server/forms.ts'
import { render } from '#lib/server/pages.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id: wikiId } = await currentWiki(event)
  const { content, conflict, ...change } = await core.waiting.read(actor, idOf(event))
  const body = content && await render(actor, wikiId, content.document, { change: change.id })
  const choices = conflict && await showConflict(event, conflict, change.id)
  event.locals.pageCss = `${body?.css ?? ''}${choices?.css ?? ''}` || null
  return {
    change, body, tags: content?.tags ?? [], conflict: choices,
    done: ['approved', 'declined'].find((done) => done === event.url.searchParams.get('done')) ?? null,
  }
}

function idOf({ params }: Pick<RequestEvent, 'params'>): string {
  if (!UUID.test(params.id)) throw new Problem('no-change', 'There is no such change.')
  return params.id
}

/** On to what waits next, so that a moderator can work through the list. */
async function goOn(event: RequestEvent, done: 'approved' | 'declined'): Promise<never> {
  const { changes } = await core.waiting.list(event.locals.actor, (await currentWiki(event)).id, {})
  redirect(303, `/-/waiting${changes[0] ? `/${changes[0].id}` : ''}?done=${done}`)
}

function readPicks(field: Fields) {
  if (!field('revision')) return undefined
  const parts = field('conflicts').split(',').filter(Boolean).map((index) => field(`choice-${index}`) as PickedPart)
  return { title: (field('title-choice') || undefined) as 'mine' | 'theirs' | undefined, parts, revision: Number(field('revision')) }
}

export const actions: Actions = {
  approve: formAction(async (event, field, data) => {
    try {
      await core.waiting.approve(event.locals.actor, idOf(event), {
        version: Number(field('version')), picks: readPicks(field), viewers: field('viewers') as Role || undefined,
        images: data.getAll('image').flatMap((image) => readSeen(String(image)) ?? []),
      })
    } catch (problem) {
      // The screen shows the new state of the page below this message.
      if (!(problem instanceof Problem) || problem.code !== 'conflict') throw problem
      const { by } = problem.details as { by: Author }
      throw new Problem('conflict', `${by.name} saved this page in the meantime. Choose what to keep.`)
    }
    return goOn(event, 'approved')
  }),
  decline: formAction(async (event, field) => {
    await core.waiting.decline(event.locals.actor, idOf(event), { version: Number(field('version')), reason: field('reason') })
    return goOn(event, 'declined')
  }),
  withdraw: formAction(async (event) => {
    const { page } = await core.waiting.read(event.locals.actor, idOf(event))
    await core.waiting.withdraw(event.locals.actor, idOf(event))
    redirect(303, page ? pagePath(page) : '/-/waiting')
  }),
}
