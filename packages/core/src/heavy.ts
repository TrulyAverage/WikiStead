import { Worker } from 'node:worker_threads'
import type { Field, OwnElement } from '@wikistead/document'
import type { TemplateResult } from '@wikistead/elements'
import type { ParseResult } from '@wikistead/markup'
import type { CompiledCss, CssPlace, ImagePlace } from '@wikistead/theme'
import type { LineChange } from './compare.ts'
import { mergeTags, mergeValue } from './merge.ts'
import { Problem } from './problem.ts'
import type { Comparison, Content, Merge } from './versions.ts'

interface Own {
  elements: OwnElement[]
  kept: string[]
}

export interface Heavy {
  /** `own` are the elements that the wiki made itself, and names of those that the page can keep. */
  parse(markup: string, own?: Own): Promise<ParseResult>
  /** See `parseTemplate`. */
  template(code: string, fields: Field[], own: Own): Promise<TemplateResult>
  merge(base: Content, mine: Content, theirs: Content): Promise<Merge>
  compare(before: Content, after: Content, own?: OwnElement[]): Promise<Comparison>
  /** See `compileCss`. */
  css(source: string, place?: CssPlace): Promise<CompiledCss>
  /** See `findImages`. */
  images(css: string): Promise<ImagePlace[]>
  /** See `compareLines`. */
  lines(before: string, after: string): Promise<LineChange[] | null>
  close(): Promise<void>
}

interface Job {
  message: { task: string; input: unknown[] }
  resolve(result: unknown): void
  reject(error: unknown): void
}

interface Thread {
  worker: Worker
  ready: boolean
  job: Job | null
  timer?: NodeJS.Timeout
}

const tooComplex = () => new Problem('too-complex', 'This page takes too long to read. Split it into smaller pages or remove repeated formatting.')

/**
 * Work whose duration depends on what people wrote. It runs in worker threads, so that it holds nobody else up, and is
 * stopped after `timeout` milliseconds. Threads start when they are first needed.
 */
export function createHeavy(options: { workers: number; timeout: number; queue: number }): Heavy {
  const threads = new Set<Thread>()
  const waiting: Job[] = []

  function start(): void {
    const worker = new Worker(new URL('./heavy-worker.ts', import.meta.url), { resourceLimits: { maxOldGenerationSizeMb: 512 } })
    const thread: Thread = { worker, ready: false, job: null }
    threads.add(thread)
    worker.on('message', (result) => {
      if (thread.ready) finish(thread, (job) => job.resolve(result))
      thread.ready = true
      next(thread)
    })
    worker.on('error', (error) => replace(thread, error))
  }

  function finish(thread: Thread, settle: (job: Job) => void): void {
    clearTimeout(thread.timer)
    const { job } = thread
    thread.job = null
    if (job) settle(job)
  }

  function replace(thread: Thread, error: unknown): void {
    threads.delete(thread)
    void thread.worker.terminate()
    if (!thread.ready) {
      // It never started, so nothing would answer those who wait.
      for (const job of waiting.splice(0)) job.reject(error)
    }
    finish(thread, (job) => job.reject(error))
    if (waiting.length > 0) start()
  }

  function next(thread: Thread): void {
    const job = waiting.shift()
    if (!job) return thread.worker.unref()
    thread.job = job
    thread.worker.ref()
    thread.timer = setTimeout(() => replace(thread, tooComplex()), options.timeout)
    thread.worker.postMessage(job.message)
  }

  function run<Result>(task: string, input: unknown[]): Promise<Result> {
    return new Promise((resolve, reject) => {
      const free = [...threads].find((thread) => thread.ready && !thread.job)
      const starting = [...threads].filter((thread) => !thread.ready).length
      const room = options.workers - threads.size + starting
      if (!free && waiting.length >= options.queue + room) {
        return reject(new Problem('busy', 'Too many pages are being saved right now. Try again in a moment.'))
      }
      waiting.push({ message: { task, input }, resolve: resolve as Job['resolve'], reject })
      if (free) next(free)
      else if (threads.size < options.workers) start()
    })
  }

  return {
    parse: (markup, own = { elements: [], kept: [] }) => run('parse', [markup, own]),
    template: (code, fields, own) => run('template', [code, fields, own]),
    compare: (before, after, own) => run('compare', [before, after, own]),
    css: (source, place) => run('css', [source, place]),
    images: (css) => run('images', [css]),
    lines: (before, after) => run('lines', [before, after]),
    async merge(base, mine, theirs) {
      try {
        return await run<Merge>('merge', [base, mine, theirs])
      } catch (error) {
        if (!(error instanceof Problem) || error.code !== 'too-complex') throw error
        return {
          ok: false, title: mergeValue(base.title, mine.title, theirs.title), tags: mergeTags(base.tags, mine.tags, theirs.tags), theme: mergeValue(base.theme, mine.theme, theirs.theme),
          parts: [{ kind: 'conflict', mine: mine.document.children, theirs: theirs.document.children }],
        }
      }
    },
    async close() {
      await Promise.all([...threads].map((thread) => thread.worker.terminate()))
      threads.clear()
    },
  }
}
