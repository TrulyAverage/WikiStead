import { coreRegistry, type PageDocument } from '@wikistead/document'
import type { Editor } from '@wikistead/editor/code'
import type { ELEMENTS } from '@wikistead/editor/samples'
import type { InsertMenu, LookUp, SelectedElement, VisualEditor } from '@wikistead/editor/visual'
import type { ElementPosition } from '@wikistead/markup'
import { tick } from 'svelte'
import { createChecker, type Found } from './check.ts'

export type Mode = 'visual' | 'code'

const CHOICE = 'editor'
const FIX_FIRST = 'Fix these places first, then switch.'
const NOT_LOADED = 'The editor could not be loaded. Check your connection, then reload this page. Your text is kept.'
const TOO_COMPLEX = 'This page is too complex for the visual editor. You can keep editing its code.'

interface Options {
  /** The person changed the page. */
  changed(): void
  /** They pasted or dropped an image. */
  image(file: File): void
  /** They want to write the text of the selected footnote. */
  note(): void
  /** They want to add or change a link. */
  link(): void
  /** They want an image or a gallery. */
  pick(kind: 'image' | 'gallery'): void
  /** They want to change a title in the page. */
  title(): void
}

/** The text of a page in two editors, of which one is open. The one that is closed is brought up to date when it opens. */
export class Writing {
  /** Null until an editor runs. Until then there is a plain field. */
  mode: Mode | null = $state.raw(null)
  busy = $state.raw(false)
  note = $state.raw('')
  problems: Found[] | null = $state.raw(null)
  /** The elements around the cursor of the visual editor, outermost first. */
  selected: SelectedElement[] = $state.raw([])
  /** Whether the last of them is selected itself. */
  chosen = $state.raw(false)
  /** Grows with every change in the visual editor, for buttons that depend on it. */
  version = $state.raw(0)
  menu: InsertMenu | null = $state.raw(null)
  /** What happened, for people who cannot see it. */
  said = $state.raw('')
  code: Editor | null = $state.raw(null)
  visual: VisualEditor | null = $state.raw(null)
  elements: typeof ELEMENTS = $state.raw([])
  /** What belongs to the visual editor and is loaded together with it. */
  parts: typeof import('./visual-parts.ts') | null = $state.raw(null)

  private readonly options: Options
  private readonly checker = createChecker((problems) => this.report(problems))
  private hosts: Record<Mode, HTMLElement> | null = null
  private serialize: ((document: PageDocument) => string) | null = null
  /** The text both editors knew when one of them opened. */
  private agreed = ''
  /** What the visual editor holds, as text. Null if someone changed it there since it opened. */
  private seen: string | null = ''
  private written: { document: PageDocument; text: string } | null = null
  /** Changes made here instead of by the person. */
  private quiet = false
  private closed = false

  constructor(options: Options) {
    this.options = options
  }

  /** Opens the editor that was used last. */
  async start(hosts: Record<Mode, HTMLElement>, text: () => string): Promise<void> {
    this.hosts = hosts
    const choice = remembered()
    if (choice === 'code') return this.openCode(text)
    void this.load()
    // Someone may type into the plain field meanwhile.
    let read: string
    let result: Awaited<ReturnType<typeof this.checker.read>>
    do {
      read = text()
      result = await this.checker.read(read)
      if (result) await this.load()
      if (this.closed) return
    } while (read !== text())
    if (result?.ok) return this.openVisual(read, result.document)
    if (!result) this.note = TOO_COMPLEX
    await this.openCode(text)
    if (result) this.report(result.problems)
  }

  text(): string {
    if (this.mode === 'code') return this.code!.text()
    if (this.mode === 'visual' && this.seen === null) {
      const document = this.visual!.document()
      if (this.written?.document !== document) this.written = { document, text: this.serialize!(document) }
      return this.written.text
    }
    return this.agreed
  }

  /** Opens the other editor at the same place. */
  async switchTo(mode: Mode): Promise<void> {
    if (this.busy || this.mode === mode || !this.hosts) return
    this.busy = true
    this.note = ''
    try {
      const text = this.text()
      const result = await this.checker.read(text)
      if (this.closed) return
      if (mode === 'code') {
        const path = this.visual!.selectedPath()
        await this.openCode(text)
        remember(mode)
        const line = result?.ok ? lineOf(result.positions, path) : null
        this.busy = false
        await tick()
        if (line) this.code!.goTo(line, 1)
        else this.code!.focus()
      } else if (!result) this.note = TOO_COMPLEX
      else if (!result.ok) {
        this.note = FIX_FIRST
        this.report(result.problems)
      } else {
        const path = pathOf(result.positions, this.code!.line())
        await this.openVisual(text, result.document)
        remember(mode)
        this.busy = false
        await tick()
        if (path) this.visual!.select(path)
        this.visual!.focus()
      }
    } catch (error) {
      console.error(error)
      this.note = NOT_LOADED
    } finally {
      this.busy = false
    }
  }

  /** Replaces everything, as when someone restores earlier work. */
  async put(text: string): Promise<void> {
    this.agreed = text
    if (!this.mode) return
    this.note = ''
    if (this.mode === 'code') {
      this.quietly(() => this.code!.setText(text))
      return this.check()
    }
    // From here on `text()` gives the new text, even before the editor shows it.
    this.mode = null
    this.busy = true
    try {
      const result = await this.checker.read(text)
      if (this.closed) return
      if (result?.ok) await this.openVisual(text, result.document)
      else {
        if (!result) this.note = TOO_COMPLEX
        await this.openCode(text)
        this.report(result?.problems ?? [])
      }
    } catch (error) {
      // The plain field is shown, which holds the same text.
      console.error(error)
      this.note = NOT_LOADED
    } finally {
      this.busy = false
    }
  }

  /** Goes to a mistake, in the editor that can show it. */
  async goTo({ line, column, path }: Found): Promise<void> {
    if (path) {
      if (this.mode === 'code') await this.switchTo('visual')
      if (this.mode !== 'visual') return
      this.visual!.select(path)
      this.visual!.focus()
    } else if (line) {
      if (this.mode === 'visual') await this.switchTo('code')
      this.code?.goTo(line, column ?? 1)
    } else this.focus()
  }

  focus(): void {
    if (this.mode === 'code') this.code!.focus()
    else this.visual?.focus()
  }

  close(): void {
    this.closed = true
    this.checker.close()
    this.code?.destroy()
    this.visual?.destroy()
    this.code = null
    this.visual = null
    this.mode = null
  }

  private async load() {
    const [{ createVisualEditor }, { serializeMarkup }, parts] = await Promise.all([import('@wikistead/editor/visual'), import('@wikistead/markup'), import('./visual-parts.ts')])
    this.parts = parts
    this.serialize = (document) => serializeMarkup(document, coreRegistry)
    return createVisualEditor
  }

  private async openCode(current: string | (() => string)): Promise<void> {
    let text = typeof current === 'string' ? current : ''
    if (!this.code) {
      const [{ createEditor }, samples] = await Promise.all([import('@wikistead/editor/code'), import('@wikistead/editor/samples')])
      if (this.closed) return
      if (typeof current !== 'string') text = current()
      this.elements = samples.ELEMENTS
      this.code = createEditor(this.hosts!.code, {
        text, label: 'Text', describedBy: 'Press Tab to leave the text.', image: this.options.image, changed: () => this.edited('code'),
      })
    } else this.quietly(() => this.code!.update(text))
    // The visual editor holds the same page now, if it was the one that was open.
    if (this.mode === 'visual') this.seen = text
    this.take(text, 'code')
  }

  private async openVisual(text: string, document: PageDocument): Promise<void> {
    if (!this.visual) {
      const createVisualEditor = await this.load()
      if (this.closed) return
      this.visual = createVisualEditor(this.hosts!.visual, {
        document, label: 'Text', describedBy: 'Press Tab to leave the text. Press Escape to select the element around the cursor.',
        lookUp, image: this.options.image, title: this.options.title, pick: this.options.pick, note: this.options.note, link: this.options.link,
        menu: (menu) => { this.menu = menu },
        changed: () => this.edited('visual'),
        notice: (text) => { this.note = text },
        say: (text) => { this.said = text },
        selected: (elements, chosen) => {
          this.selected = elements
          this.chosen = chosen
          this.version++
        },
      })
    } else if (text !== this.seen) this.quietly(() => this.visual!.setDocument(document))
    this.seen = text
    this.take(text, 'visual')
  }

  private take(text: string, mode: Mode): void {
    const focused = document.activeElement?.id === 'text'
    this.agreed = text
    this.mode = mode
    this.checker.forget()
    this.report([])
    if (focused) void tick().then(() => this.focus())
  }

  private quietly(change: () => void): void {
    this.quiet = true
    try {
      change()
    } finally {
      this.quiet = false
    }
  }

  private edited(from: Mode): void {
    if (this.quiet || this.mode !== from) return
    if (from === 'visual') {
      this.seen = null
      this.version++
    }
    this.note = ''
    this.options.changed()
    this.check()
  }

  private check(): void {
    this.checker.check(() => (this.mode === 'visual' ? this.visual!.document() : this.text()))
  }

  private report(problems: Found[]): void {
    this.problems = problems
    if (this.mode === 'code') this.code?.show(problems.flatMap(({ line, column = 1, message }) => (line ? [{ line, column, message }] : [])))
  }
}

async function lookUp(names: { links: string[]; images: string[] }): Promise<LookUp> {
  const response = await fetch('/-/look-up', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(names) })
  if (!response.ok) throw new Error('The names could not be looked up.')
  return await response.json() as LookUp
}

/** The innermost element on a line, or else the last one before it. */
function pathOf(positions: ElementPosition[], line: number): number[] | null {
  const on = positions.findLast(({ startLine, endLine }) => startLine <= line && line <= endLine)
  return (on ?? positions.findLast(({ startLine }) => startLine <= line))?.path ?? null
}

/** The first line of an element, or of the closest one around it that has a line. */
function lineOf(positions: ElementPosition[], path: number[]): number | null {
  const lines = new Map(positions.map(({ path, startLine }) => [path.join(), startLine]))
  for (let length = path.length; length > 0; length--) {
    const line = lines.get(path.slice(0, length).join())
    if (line) return line
  }
  return null
}

function remembered(): Mode {
  try {
    return localStorage.getItem(CHOICE) === 'code' ? 'code' : 'visual'
  } catch {
    return 'visual'
  }
}
function remember(mode: Mode): void {
  try {
    localStorage.setItem(CHOICE, mode)
  } catch {
    // The next visit starts with the visual editor again.
  }
}
