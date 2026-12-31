import { error } from '@sveltejs/kit'
import type { Actor } from '@wikistead/core'
import { type FormResult } from './forms.ts'

/** The operator asking. Others do not learn that these screens exist. */
export function requireOperator({ locals }: { locals: App.Locals }): Actor {
  if (!locals.actor?.operator) error(404, 'There is nothing at this address.')
  return locals.actor
}

/** Keeps a form action from everyone else, in the same way. */
export const forOperators = <Event extends { locals: App.Locals }, Result extends FormResult | object>(action: (event: Event) => Promise<Result>) =>
  async (event: Event): Promise<Result> => {
    requireOperator(event)
    return action(event)
  }
