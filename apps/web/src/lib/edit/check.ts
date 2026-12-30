import type { MarkupProblem } from '@wikistead/markup'

const PATIENCE = 3000

/** Looks for mistakes in the text without holding up the person who writes. */
export function createChecker(report: (problems: MarkupProblem[]) => void) {
  let worker: Worker | null = null
  let id = 0
  let waiting: ReturnType<typeof setTimeout> | undefined
  let stuck: ReturnType<typeof setTimeout> | undefined

  const stop = () => {
    clearTimeout(stuck)
    worker?.terminate()
    worker = null
  }

  function run(text: string): void {
    // A check that still runs is about older text.
    if (stuck) stop()
    if (!worker) {
      worker = new Worker(new URL('./check-worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = ({ data }: MessageEvent<{ id: number; problems: MarkupProblem[] }>) => {
        if (data.id !== id) return
        clearTimeout(stuck)
        stuck = undefined
        report(data.problems)
      }
    }
    worker.postMessage({ id: ++id, text })
    // Some text takes too long. The server decides about it when it is saved.
    stuck = setTimeout(() => {
      stop()
      stuck = undefined
      report([])
    }, PATIENCE)
  }

  return {
    check(text: string): void {
      clearTimeout(waiting)
      waiting = setTimeout(() => run(text), 500)
    },
    close(): void {
      clearTimeout(waiting)
      stop()
    },
  }
}
