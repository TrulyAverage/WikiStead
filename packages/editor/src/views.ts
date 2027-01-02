import type { ElementNode } from '@wikistead/document'
import { elementLook, type HeadingEntry, renderContents } from '@wikistead/render'
import { DOMSerializer, type Mark, type Node } from 'prosemirror-model'
import { NodeSelection, Plugin, PluginKey, Selection } from 'prosemirror-state'
import { Decoration, DecorationSet, type EditorProps, type EditorView, type NodeView, type ViewMutationRecord } from 'prosemirror-view'
import type { Assets, GetPosition } from './assets.ts'
import { OwnView, type OwnOptions } from './own-view.ts'
import { registryOf, settingsIn } from './schema.ts'

/** A view that looks as the schema says, with parts added around its content. */
class ElementView implements NodeView {
  dom: HTMLElement
  contentDOM: HTMLElement | undefined
  protected node: Node

  constructor(node: Node) {
    this.node = node
    const { dom, contentDOM } = DOMSerializer.renderSpec(document, node.type.spec.toDOM!(node))
    this.dom = dom as HTMLElement
    this.contentDOM = contentDOM
  }

  update(node: Node): boolean {
    if (!node.sameMarkup(this.node)) return false
    this.node = node
    return true
  }

  ignoreMutation(mutation: ViewMutationRecord): boolean {
    if (mutation.type === 'selection') return false
    return !this.contentDOM?.contains(mutation.target)
  }
}

/** The picture of an image or info box, or a line that says it is missing. */
function showPicture(holder: HTMLElement, name: string, alt: string, assets: Assets): void {
  const picture = name ? assets.picture(name) : null
  if (picture === undefined) return
  if (picture === null) {
    const missing = document.createElement('p')
    missing.className = 'ws-missing-file'
    missing.textContent = `Image not found: ${name}`
    holder.replaceChildren(missing)
    return
  }
  if (holder.querySelector('img')?.src === new URL(picture.url, location.href).href) return
  const image = document.createElement('img')
  Object.assign(image, { src: picture.url, width: picture.width, height: picture.height, alt, draggable: false })
  image.addEventListener('error', () => assets.failed(name), { once: true })
  holder.replaceChildren(image)
}

class ImageView extends ElementView {
  private readonly assets: Assets
  private readonly holder = document.createElement('div')
  private readonly unlisten: () => void

  constructor(node: Node, assets: Assets) {
    super(node)
    this.assets = assets
    this.holder.className = 'ws-picture'
    this.dom.append(this.holder)
    const { caption } = settingsIn(node)
    if (caption) {
      const text = document.createElement('figcaption')
      text.textContent = String(caption)
      this.dom.append(text)
    }
    this.show()
    this.unlisten = assets.listen(() => this.show())
  }

  private show(): void {
    const settings = settingsIn(this.node)
    const name = String(settings.file ?? '')
    showPicture(this.holder, name, String(settings.alt ?? ''), this.assets)
    // Without a width of its own, the figure is as wide as its picture, which is known only now.
    const element: ElementNode = { type: 'image', settings }
    for (const part of elementLook(element, registryOf(this.node.type.schema), (name && this.assets.picture(name)?.width) || undefined)) {
      if (typeof part === 'string') this.dom.classList.add(part)
      else this.dom.style.setProperty(part.property, part.value)
    }
  }

  destroy(): void {
    this.unlisten()
  }
}

class InfoboxView extends ElementView {
  private readonly unlisten: (() => void) | undefined

  constructor(node: Node, assets: Assets) {
    super(node)
    const { image, title } = settingsIn(node)
    if (!image) return
    const holder = document.createElement('div')
    holder.className = 'ws-picture'
    holder.contentEditable = 'false'
    this.contentDOM!.before(holder)
    const show = () => showPicture(holder, String(image), String(title ?? ''), assets)
    show()
    this.unlisten = assets.listen(show)
  }

  destroy(): void {
    this.unlisten?.()
  }
}

/** Positions of the open tab of each group. A tab with the cursor in it is always open. */
const openTabs = new PluginKey<ReadonlyMap<number, number>>('openTabs')

export const openTab = (view: EditorView, group: number, index: number) => view.dispatch(view.state.tr.setMeta(openTabs, { group, index }).setMeta('addToHistory', false))

export function tabs(): Plugin {
  return new Plugin<ReadonlyMap<number, number>>({
    key: openTabs,
    state: {
      init: () => new Map(),
      apply(tr, before) {
        let open = before
        if (tr.docChanged && before.size > 0) {
          const moved = new Map<number, number>()
          for (const [position, index] of before) {
            const { pos, deleted } = tr.mapping.mapResult(position)
            const node = deleted ? null : tr.doc.nodeAt(pos)
            if (node?.type.name === 'tabs') moved.set(pos, Math.min(index, node.childCount - 1))
          }
          open = moved
        }
        const set = (group: number, index: number) => { if ((open.get(group) ?? 0) !== index) open = new Map(open).set(group, index) }
        const chosen = tr.getMeta(openTabs) as { group: number; index: number } | undefined
        if (chosen) set(chosen.group, chosen.index)
        else if (tr.selectionSet || tr.docChanged) {
          const { selection } = tr
          const { $from } = selection
          for (let depth = 1; depth <= $from.depth; depth++) {
            if ($from.node(depth).type.name !== 'tabs') continue
            const inside = $from.depth > depth || (selection instanceof NodeSelection && selection.node.type.name === 'tab')
            if (inside) set($from.before(depth), Math.min($from.index(depth), $from.node(depth).childCount - 1))
          }
        }
        return open
      },
    },
    props: {
      decorations(state) {
        const open = openTabs.getState(state)!
        const found: Decoration[] = []
        state.doc.descendants((node, position) => {
          if (node.type.name === 'tabs') {
            node.forEach((tab, offset, index) => {
              const from = position + 1 + offset
              if (index !== (open.get(position) ?? 0)) found.push(Decoration.node(from, from + tab.nodeSize, { hidden: 'hidden' }))
            })
          }
          return !node.inlineContent
        })
        return found.length > 0 ? DecorationSet.create(state.doc, found) : null
      },
    },
  })
}

class TabsView extends ElementView {
  private readonly list = document.createElement('div')
  private readonly view: EditorView
  private readonly position: GetPosition
  private open = -1

  constructor(node: Node, view: EditorView, position: GetPosition) {
    super(node)
    this.view = view
    this.position = position
    this.list.className = 'ws-tablist'
    this.list.contentEditable = 'false'
    this.contentDOM = document.createElement('div')
    this.contentDOM.className = 'ws-body'
    this.dom.append(this.list, this.contentDOM)
    this.show()
  }

  override update(node: Node): boolean {
    const before = this.node
    if (!super.update(node)) return false
    const open = this.openIndex()
    const titles = (tabs: Node) => tabs.children.map((tab) => settingsIn(tab).title).join('\n')
    if (open !== this.open || titles(before) !== titles(node)) this.show()
    return true
  }

  private openIndex(): number {
    const position = this.position()
    return (position === undefined ? undefined : openTabs.getState(this.view.state)?.get(position)) ?? 0
  }

  private show(): void {
    this.open = this.openIndex()
    this.list.replaceChildren(...this.node.children.map((tab, index) => {
      const button = document.createElement('button')
      button.type = 'button'
      // Tab leaves the text. The settings panel has the way to other tabs for people who use the keyboard.
      button.tabIndex = -1
      button.textContent = String(settingsIn(tab).title ?? '')
      button.setAttribute('aria-pressed', String(index === this.open))
      button.dataset.tab = String(index)
      button.addEventListener('mousedown', (event) => event.preventDefault())
      button.addEventListener('click', () => this.go(index))
      return button
    }))
  }

  private go(index: number): void {
    const { state } = this.view
    const $tab = state.doc.resolve(state.doc.resolve(this.position()! + 1).posAtIndex(index) + 1)
    this.view.dispatch(state.tr.setSelection(Selection.near($tab)))
    this.view.focus()
  }
}

/** Footnotes in a heading are not part of its text. */
const headingText = (node: Node) => node.children.map((child) => child.text ?? '').join('')

/** Shows headings as they are at the moment. */
class ContentsView extends ElementView {
  show(headings: HeadingEntry[]): void {
    const html = renderContents(headings, Number(settingsIn(this.node).depth ?? 3))
    // The renderer escapes what people wrote.
    if (html !== this.dom.innerHTML) this.dom.innerHTML = html || '<p class="ws-hint">The headings of this page will be listed here.</p>'
  }
}

class NoteView extends ElementView {
  constructor(node: Node) {
    super(node)
    this.contentDOM = undefined
    this.dom = document.createElement('sup')
    this.dom.className = 'ws-note'
    this.dom.setAttribute('role', 'img')
  }

  show(number: number): void {
    if (this.dom.textContent === String(number)) return
    this.dom.textContent = String(number)
    this.dom.setAttribute('aria-label', `Footnote ${number}`)
  }

  override update(node: Node): boolean {
    this.node = node.type === this.node.type ? node : this.node
    return node.type === this.node.type
  }
}

/** Gives footnotes their numbers and tables of contents their headings, a moment after a change. */
export function overview(live: Set<ContentsView | NoteView>): Plugin {
  return new Plugin({
    view(view) {
      let timer: ReturnType<typeof setTimeout> | undefined
      const show = () => {
        timer = undefined
        if (live.size === 0) return
        const headings: HeadingEntry[] = []
        let notes = 0
        const contents: ContentsView[] = []
        const byDom = new Map<globalThis.Node, ContentsView | NoteView>(Array.from(live, (item) => [item.dom, item]))
        view.state.doc.descendants((node, position) => {
          if (node.type.name === 'heading') headings.push({ level: Number(settingsIn(node).level ?? 2), id: '', text: headingText(node) })
          const item = node.type.name === 'footnote' || node.type.name === 'toc' ? byDom.get(view.nodeDOM(position)!) : undefined
          if (item instanceof NoteView) item.show(++notes)
          if (item instanceof ContentsView) contents.push(item)
          return node.type.name !== 'footnote'
        })
        for (const item of contents) item.show(headings)
      }
      show()
      return {
        update: (_, before) => { if (!before.doc.eq(view.state.doc)) timer ??= setTimeout(show, 50) },
        destroy: () => clearTimeout(timer),
      }
    },
  })
}

/** Links look different if there is no page behind them. */
export function linkView(mark: Mark, assets: Assets) {
  const dom = document.createElement('a')
  dom.href = String(mark.attrs.href)
  const show = () => { dom.classList.toggle('ws-missing', assets.isMissing(String(mark.attrs.href))) }
  show()
  const unlisten = assets.listen(show)
  return { dom, destroy: unlisten, ignoreMutation: (mutation: ViewMutationRecord) => mutation.type === 'attributes' }
}

export function views(assets: Assets, live: Set<ContentsView | NoteView>, own: OwnOptions): Pick<EditorProps, 'nodeViews' | 'markViews'> {
  const keep = <T extends ContentsView | NoteView>(item: T): T => {
    live.add(item)
    return Object.assign(item, { destroy: () => live.delete(item) })
  }
  return {
    nodeViews: {
      own: (node) => new OwnView(node, assets, own),
      ownAlone: (node) => new OwnView(node, assets, own),
      image: (node) => new ImageView(node, assets),
      infobox: (node) => new InfoboxView(node, assets),
      tabs: (node, view, position) => new TabsView(node, view, position),
      toc: (node) => keep(new ContentsView(node)),
      footnote: (node) => keep(new NoteView(node)),
    },
    markViews: { linkMark: (mark) => linkView(mark, assets) },
  }
}
