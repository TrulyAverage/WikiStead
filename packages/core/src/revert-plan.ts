/** What a page is at some time. Images use the same shape, with their stored data and description as `contentId`. */
export interface PageState {
  contentId: string
  category: string
  name: string
  deleted: boolean
}

/** One step in a history, with the state after it. */
export interface HistoryEntry extends PageState {
  number: number
  authorId: string
  at: Date
  /** Set if this step belongs to a revert or to undoing one. */
  revertId: string | null
  /** Whether that revert was undone here, so that both steps together changed nothing. */
  undone: boolean
}

export type PagePlan<Entry extends HistoryEntry = HistoryEntry> =
  | { do: 'nothing' }
  /**
   * `source` is the step the state comes from, and `work` what the person did since. `from` is the number of the step
   * before that, or null if they began the page.
   */
  | { do: 'set'; state: PageState; source: Entry; from: number | null; work: Entry[] }
  | { do: 'leave'; reason: 'changed-since'; from: number | null; work: Entry[] }

export const stateOf = ({ contentId, category, name, deleted }: PageState): PageState => ({ contentId, category, name, deleted })
export const sameState = (one: PageState, other: PageState): boolean =>
  one.contentId === other.contentId && one.category === other.category && one.name === other.name && one.deleted === other.deleted

/** Takes out what earlier reverts removed, so that the rest reads as if it had never happened. */
function withoutReverts<Entry extends HistoryEntry>(history: Entry[]): Entry[] {
  const rest: Entry[] = []
  for (const entry of history) {
    if (entry.revertId === null) rest.push(entry)
    else if (!entry.undone) {
      const back = rest.findLastIndex((earlier) => sameState(earlier, entry))
      if (back >= 0) rest.length = back + 1
      // It removed a page that the person had begun.
      else if (entry.deleted) rest.length = 0
      else rest.push(entry)
    }
  }
  return rest
}

/** Works out how to take back what someone did to one page. */
export function planPage<Entry extends HistoryEntry>(history: Entry[], { target, since, until }: { target: string; since: Date; until: Date }): PagePlan<Entry> {
  const steps = withoutReverts(history)
  const isWork = ({ authorId, at }: Entry) => authorId === target && at >= since && at <= until
  const first = steps.findIndex(isWork)
  if (first === -1) return { do: 'nothing' }
  const now = history.at(-1)!
  const before = steps[first - 1]
  const state = before ? stateOf(before) : { ...stateOf(now), deleted: true }
  if (sameState(state, now)) return { do: 'nothing' }
  const later = steps.slice(first)
  const found = { from: before?.number ?? null, work: later.filter(isWork) }
  if (found.work.length < later.length) return { do: 'leave', reason: 'changed-since', ...found }
  return { do: 'set', state, source: before ?? now, ...found }
}

export const addressKey = ({ category, name }: Pick<PageState, 'category' | 'name'>): string => `${category}:${name}`

/**
 * Finds out which pages can get the address they had. `taken` holds the addresses of all other pages. A page that is
 * left keeps the address it has now, which another one may have been waiting for, so this repeats until it settles.
 */
export function settleAddresses(plans: { pageId: string; now: PageState; next: PageState }[], taken: Set<string>): { set: string[]; leave: string[] } {
  const left = new Set<string>()
  for (let settled = false; !settled;) {
    settled = true
    const used = new Set(taken)
    for (const { pageId, now } of plans) if (left.has(pageId) && !now.deleted) used.add(addressKey(now))
    for (const { pageId, next } of plans) {
      if (left.has(pageId) || next.deleted) continue
      const address = addressKey(next)
      if (used.has(address)) {
        left.add(pageId)
        settled = false
      }
      used.add(address)
    }
  }
  const ids = plans.map(({ pageId }) => pageId)
  return { set: ids.filter((id) => !left.has(id)), leave: ids.filter((id) => left.has(id)) }
}
