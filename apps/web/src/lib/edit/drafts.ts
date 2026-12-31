import type { Draft } from '#lib/server/editing.ts'

const PREFIX = 'draft:'
const KEEP = 30 * 24 * 60 * 60 * 1000
const MOST = 5

export interface Kept {
  draft: Draft
  at: number
}

/** Unsaved work, kept in the browser, the latest first. Every function works, without effect, if the browser does not allow storage. */
export function draftsOf(username: string, page: string) {
  const key = `${PREFIX}${username}:${page}`
  return {
    read(): Kept[] {
      try {
        for (const name of Object.keys(localStorage)) {
          if (name.startsWith(PREFIX) && parse(localStorage.getItem(name)).length === 0) localStorage.removeItem(name)
        }
        return parse(localStorage.getItem(key))
      } catch {
        return []
      }
    },
    /** Returns whether it worked. */
    write(kept: Kept[]): boolean {
      try {
        if (kept.length > 0) localStorage.setItem(key, JSON.stringify(kept.slice(0, MOST)))
        else localStorage.removeItem(key)
        return true
      } catch {
        return kept.length === 0
      }
    },
  }
}

function parse(text: string | null): Kept[] {
  try {
    return (JSON.parse(text ?? '[]') as Kept[]).filter(({ at, draft }) => Date.now() - at < KEEP && typeof draft.text === 'string')
  } catch {
    return []
  }
}
