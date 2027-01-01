import { parentPort, workerData } from 'node:worker_threads'
import { connect } from '@wikistead/db'
import { openStore, type StoreOptions } from './file-store.ts'
import { describe } from './problem.ts'
import { type Finished, runNext } from './transfer-jobs.ts'

export interface WorkerSettings {
  databaseUrl: string
  baseUrl: string
  singleWiki: boolean
  uploadLimit: number
  wikiStorage: number
  approveWikis: boolean
  /** Addresses cannot be handed to a thread, so the one of an S3 service is a text here. */
  files: { kind: 'disk'; folder: string } | (Omit<Extract<StoreOptions, { kind: 's3' }>, 'endpoint'> & { endpoint: string })
}
export type FromWorker = { finished: Finished } | 'stopped'

/** How long to wait before looking again. Whatever this server adds is announced. */
const LOOK_EVERY = 15_000

const { databaseUrl, baseUrl, files, ...settings } = workerData as WorkerSettings
const db = connect(databaseUrl, { max: 3 })
const context = {
  ...settings, db, baseUrl: new URL(baseUrl), now: () => new Date(), files: openStore(files.kind === 's3' ? { ...files, endpoint: new URL(files.endpoint) } : files),
}
const stop = new AbortController()
let wake = () => {}
let woken = false

parentPort!.on('message', (message: 'wake' | 'stop') => {
  if (message === 'stop') stop.abort()
  woken = true
  wake()
})

while (!stop.signal.aborted) {
  woken = false
  try {
    const finished = await runNext(context, { signal: stop.signal })
    if (finished) {
      parentPort!.postMessage({ finished } satisfies FromWorker)
      continue
    }
  } catch (error) {
    console.error('The queue of exports and restores could not be read:', describe(error))
  }
  if (!woken) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, LOOK_EVERY)
      wake = () => { clearTimeout(timer); resolve() }
    })
  }
}
await db.$client.end({ timeout: 5 })
parentPort!.postMessage('stopped' satisfies FromWorker)
parentPort!.close()
