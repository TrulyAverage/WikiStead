const PATIENCE = 3000

/** Leaves out the number, which is given here. */
type Without<Message> = Message extends unknown ? Omit<Message, 'id'> : never

/**
 * Asks a worker one thing after the other. A new question ends work on the one before. The worker says `ready` once it
 * is loaded, and sends back the number of each question.
 */
export function createAsker<Question extends { id: number }, Answer extends { id: number }>(start: () => Worker) {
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
    async ask(question: Without<Question>): Promise<Answer | null> {
      if (stop) end()
      const number = ++id
      if (!worker) {
        const created = worker = start()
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
          current.postMessage({ ...question, id: number })
        })
      })
    },
    end,
  }
}
