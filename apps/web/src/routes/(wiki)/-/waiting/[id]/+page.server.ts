import { redirect } from '@sveltejs/kit'
import { type Author, type PickedPart, Problem, type Role } from '@wikistead/core'
import { pagePath } from '#lib/page-path.ts'
import { core } from '#lib/server/app.ts'
import { showConflict } from '#lib/server/editing.ts'
import { type Fields, formAction, readSeen, UUID } from '#lib/server/forms.ts'
import { render, showBody, showLook } from '#lib/server/pages.ts'
import { currentWiki, requireActor } from '#lib/server/place.ts'
import type { Actions, PageServerLoad, RequestEvent } from './$types'

export const load: PageServerLoad = async (event) => {
  const actor = requireActor(event)
  const { id: wikiId } = await currentWiki(event)
  const { content, conflict, look, ...change } = await core.waiting.read(actor, idOf(event))
  const body = content && await render(event, wikiId, content.document, { change: change.id })
  const choices = conflict && await showConflict(event, conflict, change.id)
  showBody(event, { css: `${body?.css ?? ''}${choices?.css ?? ''}`, sheets: [...new Set([...body?.sheets ?? [], ...choices?.sheets ?? []])] })
  return {
    look: showLook(event, 'page', look), change, body, tags: content?.tags ?? [], conflict: choices,
    done: ['approved', 'declined'].find((done) => done === event.url.searchParams.get('done')) ?? null,
  }
}

function idOf({ params }: Pick<RequestEvent, 'params'>): string {
  if (!UUID.test(params.id)) throw new Problem('no-change', 'There is no such change.')
  return params.id
}

/** Where a change is in the list. Read before it is decided. */
const placeOf = async (event: RequestEvent) => {
  const { id, at } = await core.waiting.read(event.locals.actor, idOf(event))
  return `${at.getTime()}_${id}`
}

/** On to what came after it, so that a moderator can work through the list and leave out what they do not want to decide. */
async function goOn(event: RequestEvent, done: 'approved' | 'declined', before: string): Promise<never> {
  const { changes } = await core.waiting.list(event.locals.actor, (await currentWiki(event)).id, { before })
  redirect(303, `/-/waiting${changes[0] ? `/${changes[0].id}` : ''}?done=${done}`)
}

function readPicks(field: Fields) {
  if (!field('revision')) return undefined
  const parts = field('conflicts').split(',').filter(Boolean).map((index) => field(`choice-${index}`) as PickedPart)
  const side = (name: string) => (field(name) || undefined) as 'mine' | 'theirs' | undefined
  return { title: side('title-choice'), theme: side('theme-choice'), parts, revision: Number(field('revision')) }
}

export const actions: Actions = {
  approve: formAction(async (event, field, data) => {
    const place = await placeOf(event)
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
    return goOn(event, 'approved', place)
  }),
  decline: formAction(async (event, field) => {
    const place = await placeOf(event)
    await core.waiting.decline(event.locals.actor, idOf(event), { version: Number(field('version')), reason: field('reason') })
    return goOn(event, 'declined', place)
  }),
  withdraw: formAction(async (event) => {
    // Someone who was blocked since may take their change back, although they can no longer see it.
    const page = await core.waiting.read(event.locals.actor, idOf(event)).then(({ page }) => page, () => null)
    await core.waiting.withdraw(event.locals.actor, idOf(event))
    redirect(303, page ? pagePath(page) : '/-/waiting')
  }),
}
