import type { PageDocument } from '@wikistead/document'
import type { ParseResult } from '@wikistead/markup'
import { createAsker } from '#lib/asker.ts'
import type { Answer, Question } from './check-worker.ts'
import type { Own } from './own-elements.ts'

/** A mistake in the text. The code editor knows its line, the visual editor the path of its element. */
export interface Found {
  message: string
  line?: number
  column?: number
  path?: number[]
}

const startWorker = () => new Worker(new URL('./check-worker.ts', import.meta.url), { type: 'module' })

/** Looks for mistakes in the page without holding up the person who writes. Hints are about what is odd, but may be saved. */
export function createChecker(own: () => Own, report: (problems: Found[], hints: Found[]) => void) {
  const checks = createAsker<Question, Answer>(startWorker)
  const reads = createAsker<Question, Answer>(startWorker)
  let waiting: ReturnType<typeof setTimeout> | undefined
  let latest = 0
  return {
    /** Checks what `current` gives in a moment, when nobody types. */
    check(current: () => string | PageDocument): void {
      clearTimeout(waiting)
      const number = ++latest
      waiting = setTimeout(async () => {
        const content = current()
        const answer = await checks.ask({ own: own(), ...(typeof content === 'string' ? { text: content } : { document: content }) })
        // Some text takes too long. The server decides about it when it is saved.
        if (number === latest) report(answer?.problems ?? [], answer?.hints ?? [])
      }, 500)
    },
    /** What is asked now is no longer about the page. */
    forget(): void {
      clearTimeout(waiting)
      latest++
    },
    /** The page behind the markup and the lines of its elements. Null if that takes too long. */
    read: async (text: string): Promise<ParseResult | null> => (await reads.ask({ own: own(), text, read: true }))?.result ?? null,
    close(): void {
      clearTimeout(waiting)
      latest++
      checks.end()
      reads.end()
    },
  }
}
