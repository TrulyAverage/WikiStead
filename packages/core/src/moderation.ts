import { enter } from './access.ts'
import type { Actor, Context } from './context.ts'
import { can } from './permissions.ts'
import { countReports } from './reports.ts'
import { countWaiting } from './waiting.ts'

export function createModeration(context: Context) {
  const { db } = context

  return {
    /** How much there is to decide on a wiki. Null for people who do not moderate it. */
    async counts(actor: Actor | null, wikiId: string): Promise<{ waiting: number; reports: number } | null> {
      const entry = await enter(db, actor, wikiId, 'view')
      if (!actor || !can(entry.role, 'moderate', entry.wiki.permissions)) return null
      return { waiting: await countWaiting(db, entry, actor), reports: await countReports(db, entry) }
    },
  }
}
