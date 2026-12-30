import type { Draft } from '#lib/server/editing.ts'

const PREFIX = 'draft:'
const KEEP = 30 * 24 * 60 * 60 * 1000

export interface Kept {
  draft: Draft
  at: number
}

/** Unsaved work, kept in the browser. Every function works, without effect, if the browser does not allow storage. */
export function draftsOf(username: string, page: string) {
  const key = `${PREFIX}${username}:${page}`
  return {
    read(): Kept | null {
      try {
        for (const name of Object.keys(localStorage)) {
          if (name.startsWith(PREFIX) && !(Date.now() - (parse(localStorage.getItem(name))?.at ?? 0) < KEEP)) localStorage.removeItem(name)
        }
        return parse(localStorage.getItem(key))
      } catch {
        return null
      }
    },
    /** Returns whether it worked. */
    write(draft: Draft): boolean {
      try {
        localStorage.setItem(key, JSON.stringify({ draft, at: Date.now() } satisfies Kept))
        return true
      } catch {
        return false
      }
    },
    remove(): void {
      try {
        localStorage.removeItem(key)
      } catch {
        // Nothing was stored then.
      }
    },
  }
}

function parse(text: string | null): Kept | null {
  try {
    const value = JSON.parse(text ?? '') as Kept
    return typeof value.at === 'number' && typeof value.draft?.text === 'string' ? value : null
  } catch {
    return null
  }
}
