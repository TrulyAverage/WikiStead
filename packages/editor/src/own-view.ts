import { type ElementNode, ownName } from '@wikistead/document'
import { fillElements, namesIn, shownRegistry, type Template } from '@wikistead/elements'
import { renderDocument } from '@wikistead/render'
import type { Node } from 'prosemirror-model'
import type { NodeView, ViewMutationRecord } from 'prosemirror-view'
import type { Assets } from './assets.ts'
import { registryOf, settingsIn, typeOf } from './schema.ts'

export interface OwnOptions {
  /** What an element that the wiki made itself shows, by any name it has or had. Null if there is none. */
  template(name: string): Template | null
  /** Called with the names of the elements in what was drawn, which may need their CSS. */
  drawn(names: string[]): void
}

/** Stands for the content while an element is filled in. Nobody can write this on a page. */
const PLACE = `content ${Math.random()} ${Math.random()}`
const VISIBLE = 'img, hr, .ws-picture, .ws-missing-file'

/** An element that the wiki made itself, as the page shows it. Only its content can be typed into. */
export class OwnView implements NodeView {
  readonly dom = document.createElement('div')
  readonly contentDOM: HTMLElement | undefined
  private node: Node
  private drawn = ''
  private readonly assets: Assets
  private readonly options: OwnOptions
  private readonly unlisten: () => void

  constructor(node: Node, assets: Assets, options: OwnOptions) {
    this.node = node
    this.assets = assets
    this.options = options
    this.dom.className = 'ws-held'
    if (!node.isLeaf) {
      this.contentDOM = document.createElement('div')
      this.contentDOM.className = 'ws-body'
    }
    this.draw()
    this.unlisten = assets.listen(() => this.draw())
  }

  update(node: Node): boolean {
    if (node.type !== this.node.type || node.attrs.type !== this.node.attrs.type) return false
    const changed = !node.sameMarkup(this.node)
    this.node = node
    if (changed) this.draw()
    return true
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    return mutation.type !== 'selection' && !this.contentDOM?.contains(mutation.target)
  }

  destroy(): void {
    this.unlisten()
  }

  private draw(): void {
    const type = typeOf(this.node)
    const element: ElementNode = { type, settings: settingsIn(this.node), ...(this.contentDOM && { children: [{ type: 'paragraph', children: [{ type: 'text', text: PLACE }] }] }) }
    const filled = fillElements({ version: 1, children: [element] }, (name) => this.options.template(name))
    /** Pictures that nobody knows about yet. */
    const waiting = new Set<string>()
    const { html, css } = renderDocument(filled, {
      registry: shownRegistry,
      pageExists: (path) => !this.assets.isMissing(encodeURI(path)),
      resolveFile: (name) => {
        const picture = this.assets.picture(name)
        if (picture === undefined) waiting.add(name)
        return picture ?? null
      },
    })
    const drawn = [html, css, ...waiting].join('\n')
    if (drawn === this.drawn) return
    this.drawn = drawn
    this.options.drawn(namesIn(filled))

    // The renderer escapes what people wrote. Its notes belong at the end of the page.
    const shown = document.createElement('template')
    shown.innerHTML = html
    for (const notes of [...shown.content.children].slice(1)) notes.remove()
    for (const [, name, property, value] of css.matchAll(/\.(ws-v\d+)\{([\w-]+):([^}]*)\}/g)) {
      for (const styled of shown.content.querySelectorAll<HTMLElement>(`.${name}`)) styled.style.setProperty(property!, value!)
    }
    for (const missing of shown.content.querySelectorAll('.ws-missing-file')) {
      if (!waiting.has(missing.textContent!.slice('Image not found: '.length))) continue
      const empty = document.createElement('div')
      empty.className = 'ws-picture'
      missing.replaceWith(empty)
    }
    for (const part of shown.content.querySelectorAll('[id]')) part.removeAttribute('id')
    // Tab leaves the text. Whatever can be used on the page is only a picture of it here.
    for (const part of shown.content.querySelectorAll<HTMLElement>('a, summary, [tabindex]')) part.tabIndex = -1
    for (const image of shown.content.querySelectorAll('img')) image.draggable = false
    // What is closed on the page could not be written into.
    for (const details of shown.content.querySelectorAll('details')) details.open = true

    const place = [...shown.content.querySelectorAll('p')].find(({ textContent }) => textContent === PLACE)
    const visible = place || shown.content.textContent!.trim() !== '' || shown.content.querySelector(VISIBLE)
    const label = registryOf(this.node.type.schema).get(type)!.label
    if (this.contentDOM && place) place.replaceWith(this.contentDOM)
    else if (this.contentDOM) {
      const reason = this.options.template(ownName(type)!)?.content ? 'does not show this with what is filled in now:' : 'has no place for this, so the page does not show it:'
      shown.content.append(hint(`${label} ${reason}`), this.contentDOM)
    } else if (!visible) shown.content.append(hint(`${label} shows nothing yet. Fill in its fields.`))
    this.dom.replaceChildren(shown.content)
    if (this.contentDOM) this.lock(this.contentDOM)
  }

  /** Lets nobody type into what is around the content. */
  private lock(content: HTMLElement): void {
    for (let inner = content; inner !== this.dom; inner = inner.parentElement!) {
      for (const beside of inner.parentElement!.children) if (beside !== inner) beside.setAttribute('contenteditable', 'false')
    }
  }
}

function hint(text: string): HTMLElement {
  const line = document.createElement('p')
  line.className = 'ws-hint'
  line.textContent = text
  return line
}
