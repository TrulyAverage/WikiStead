import type { EditorView } from 'prosemirror-view'

export interface Picture {
  url: string
  width: number
  height: number
}
/** Links that lead nowhere and the places of images. Images that are not listed do not exist. */
export interface LookUp {
  missing: string[]
  images: Record<string, Picture>
}
export type Ask = (names: { links: string[]; images: string[] }) => Promise<LookUp>

const PART = 100
const WAIT = 200
const PAUSE = 30_000
/** Signed addresses of images expire while someone writes. A picture that is really broken is not asked for again and again. */
const RETRY = 60_000

/** What the page in the editor refers to. Asks the server about names it has not seen, and tells the views when it knows. */
export class Assets {
  private readonly ask: Ask
  private readonly links = new Map<string, boolean>()
  private readonly pictures = new Map<string, Picture | null>()
  private readonly asked = new Map<string, number>()
  private readonly listeners = new Set<() => void>()
  private readonly wanted = { links: new Set<string>(), images: new Set<string>() }
  private closed = false
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(ask: Ask) {
    this.ask = ask
  }

  /** Null if there is no such image, undefined while nobody knows yet. */
  picture(name: string): Picture | null | undefined {
    if (!this.pictures.has(name)) this.want('images', name)
    return this.pictures.get(name)
  }

  isMissing(href: string): boolean {
    if (!/^\/(?!\/)/.test(href)) return false
    const link = href.split('#')[0]!
    if (!this.links.has(link)) this.want('links', link)
    return this.links.get(link) === false
  }

  /** The address of a picture did not work. */
  failed(name: string): void {
    if (Date.now() - (this.asked.get(name) ?? 0) > RETRY) this.want('images', name)
  }

  listen(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private want(kind: 'links' | 'images', name: string): void {
    this.wanted[kind].add(name)
    this.timer ??= setTimeout(() => void this.send(), WAIT)
  }

  private async send(): Promise<void> {
    const take = (names: Set<string>) => {
      const part = [...names].slice(0, PART)
      for (const name of part) names.delete(name)
      return part
    }
    const links = take(this.wanted.links)
    const images = take(this.wanted.images)
    try {
      const answer = await this.ask({ links, images })
      for (const link of links) this.links.set(link, !answer.missing.includes(link))
      for (const name of images) {
        this.asked.set(name, Date.now())
        this.pictures.set(name, answer.images[name] ?? null)
      }
    } catch {
      // The connection or the session is gone. The names stay unknown until it works again.
      for (const link of links) this.wanted.links.add(link)
      for (const name of images) this.wanted.images.add(name)
      if (!this.closed) this.timer = setTimeout(() => void this.send(), PAUSE)
      return
    }
    if (this.closed) return
    this.timer = undefined
    if (this.wanted.links.size + this.wanted.images.size > 0) this.timer = setTimeout(() => void this.send(), 0)
    for (const listener of this.listeners) listener()
  }

  close(): void {
    this.closed = true
    clearTimeout(this.timer)
    this.listeners.clear()
  }
}

export type GetPosition = () => number | undefined
export type Views = { view: EditorView; assets: Assets }
