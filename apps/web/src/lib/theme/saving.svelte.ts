import type { ThemeDraft, ThemeEdit } from '@wikistead/core'

const PAUSE = 2000
const RETRY = 10_000
const LOST = 'The website cannot be reached. It is saved as soon as the connection is back.'

/** What the server knows about the images of a theme. */
export type Images = Pick<ThemeEdit, 'images' | 'cssImages'>
type Answer<Found> = ({ saved: number } & Found) | { code: string; message: string; details: { saved?: number } }

/** Saves the draft of a theme or an element a moment after each change. */
export class Saving<Content extends object = Pick<ThemeDraft, 'values' | 'css' | 'base'>, Found extends object = Images> {
  /** `elsewhere` means that the same person changed the draft in another window. */
  state: 'saved' | 'waiting' | 'sending' | 'failed' | 'elsewhere' = $state('saved')
  message = $state('')
  /** When it was saved here last. */
  at: Date | null = $state.raw(null)
  /** What the server knows the draft by. 0 if there is none. */
  saved: number = $state(0)
  #address: string
  #read: () => Content
  #took: (found: Found) => void
  #timer: ReturnType<typeof setTimeout> | undefined
  #running: Promise<void> | null = null
  #changed = $state(false)

  constructor(address: string, saved: number, read: () => Content, took: (found: Found) => void) {
    this.#address = address
    this.saved = saved
    this.#read = read
    this.#took = took
  }

  /** Whether something would be lost by leaving now. */
  get pending(): boolean {
    return this.#changed || this.state === 'sending'
  }

  touch(): void {
    this.#changed = true
    if (this.state === 'elsewhere') return
    if (this.state !== 'sending') this.state = 'waiting'
    this.#later(PAUSE)
  }

  #later(pause: number): void {
    clearTimeout(this.#timer)
    this.#timer = setTimeout(() => void this.flush(), pause)
  }

  /** Saves now what is not saved. Returns whether everything is. */
  async flush(): Promise<boolean> {
    clearTimeout(this.#timer)
    while (this.#running) await this.#running
    if (this.#changed && this.state !== 'elsewhere') {
      this.#running = this.#send()
      await this.#running
    }
    return !this.#changed
  }

  async #send(): Promise<void> {
    this.#changed = false
    this.state = 'sending'
    try {
      const response = await fetch(this.#address, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...this.#read(), saved: this.saved }) })
      const answer = await response.json() as Answer<Found>
      if ('code' in answer) {
        this.#changed = true
        this.state = answer.code === 'draft-changed' ? 'elsewhere' : 'failed'
        this.message = answer.message
        if (answer.details.saved !== undefined) this.#other = answer.details.saved
      } else {
        this.saved = answer.saved
        this.at = new Date()
        this.message = ''
        this.state = this.#changed ? 'waiting' : 'saved'
        this.#took(answer)
      }
    } catch {
      this.#changed = true
      this.state = 'failed'
      this.message = LOST
      this.#later(RETRY)
    } finally {
      this.#running = null
    }
  }

  #other = 0
  /** Replaces what was saved in the other window. */
  async keep(): Promise<void> {
    this.saved = this.#other
    this.state = 'waiting'
    await this.flush()
  }

  /** Forgets what is not saved, and saves nothing any more. */
  stop(): void {
    clearTimeout(this.#timer)
    this.#changed = false
  }
}
