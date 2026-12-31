import type { PageDocument } from '@wikistead/document'
import type { ParseResult } from '@wikistead/markup'
import type { Answer, Question } from './check-worker.ts'

/** A mistake in the text. The code editor knows its line, the visual editor the path of its element. */
export interface Found {
  message: string
  line?: number
  column?: number
  path?: number[]
}

const PATIENCE = 3000

/** Asks one thing after the other. A new question ends work on the one before. */
function createAsker() {
  let worker: Worker | null = null
  let ready: Promise<unknown> | null = null
  let id = 0
  let stop: (() => void) | null = null

  const end = () => {
    worker?.terminate()
    worker = null
    stop?.()
  }
  return {
    /** Null if it takes too long, if something else was asked meanwhile, or if the browser cannot do it. */
    async ask(question: { text: string; read?: boolean } | { document: PageDocument }): Promise<Answer | null> {
      if (stop) end()
      const number = ++id
      if (!worker) {
        const created = worker = new Worker(new URL('./check-worker.ts', import.meta.url), { type: 'module' })
        ready = new Promise((resolve) => {
          created.addEventListener('message', resolve, { once: true })
          created.addEventListener('error', resolve, { once: true })
        })
      }
      const current = worker
      return new Promise((resolve) => {
        const done = (answer: Answer | null) => {
          clearTimeout(timer)
          current.removeEventListener('message', receive)
          stop = null
          resolve(answer)
        }
        let timer: ReturnType<typeof setTimeout> | undefined
        const receive = ({ data }: MessageEvent<Answer | 'ready'>) => { if (data !== 'ready' && data.id === number) done(data) }
        stop = () => done(null)
        current.addEventListener('message', receive)
        void ready!.then((event) => {
          if (id !== number || worker !== current) return
          if ((event as Event).type === 'error') return end()
          timer = setTimeout(end, PATIENCE)
          current.postMessage({ id: number, ...question } satisfies Question)
        })
      })
    },
    end,
  }
}

/** Looks for mistakes in the page without holding up the person who writes. */
export function createChecker(report: (problems: Found[]) => void) {
  const checks = createAsker()
  const reads = createAsker()
  let waiting: ReturnType<typeof setTimeout> | undefined
  let latest = 0
  return {
    /** Checks what `current` gives in a moment, when nobody types. */
    check(current: () => string | PageDocument): void {
      clearTimeout(waiting)
      const number = ++latest
      waiting = setTimeout(async () => {
        const content = current()
        const answer = await checks.ask(typeof content === 'string' ? { text: content } : { document: content })
        // Some text takes too long. The server decides about it when it is saved.
        if (number === latest) report(answer?.problems ?? [])
      }, 500)
    },
    /** What is asked now is no longer about the page. */
    forget(): void {
      clearTimeout(waiting)
      latest++
    },
    /** The page behind the markup and the lines of its elements. Null if that takes too long. */
    read: async (text: string): Promise<ParseResult | null> => (await reads.ask({ text, read: true }))?.result ?? null,
    close(): void {
      clearTimeout(waiting)
      latest++
      checks.end()
      reads.end()
    },
  }
}
