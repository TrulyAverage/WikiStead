import type { Node } from 'prosemirror-model'
import { type EditorState, NodeSelection, Plugin } from 'prosemirror-state'
import type { EditorView } from 'prosemirror-view'
import { moveElementTo } from './commands.ts'
import { openTab } from './views.ts'

const WIDTH = 22
const HOLD = 500
const SCROLL_ZONE = 70

interface Place {
  position: number
  /** The line that shows it, in the window. */
  line: { left: number; top: number; width: number; height: number }
}
interface Drag {
  position: number
  startX: number
  startY: number
  x: number
  y: number
  moving: boolean
  place: Place | null
  /** The tab the pointer rests on, and since when. */
  tab: HTMLElement | null
  since: number
  frame: number
}

/** Rows and cells move with the buttons for tables. */
const PARTS_OF_TABLES = ['tableRow', 'tableCell']

/** Whether an element can be taken by its handle. In a list, that is the item instead of the text in it. */
export function movable(doc: Node, position: number): boolean {
  const node = doc.nodeAt(position)
  if (!node || node.isInline || PARTS_OF_TABLES.includes(node.type.name)) return false
  const $position = doc.resolve(position)
  return !($position.parent.type.name === 'listItem' && $position.index() === 0)
}

/** A handle beside the element under the pointer, or beside the selected one. Dragging it moves the element. */
export function handle(moved: (before: EditorState, after: EditorState, position: number) => void): Plugin {
  return new Plugin({ view: (view) => new Handle(view, moved) })
}

class Handle {
  private readonly view: EditorView
  private readonly moved: Parameters<typeof handle>[0]
  private readonly dom = document.createElement('div')
  private readonly line = document.createElement('div')
  private readonly stop = new AbortController()
  private readonly resize: ResizeObserver
  private hovered: number | null = null
  private position: number | null = null
  private drag: Drag | null = null

  constructor(view: EditorView, moved: Parameters<typeof handle>[0]) {
    this.view = view
    this.moved = moved
    this.dom.className = 'ws-handle'
    this.line.className = 'ws-drop'
    for (const element of [this.dom, this.line]) {
      // The settings panel moves elements as well, with names for everything.
      element.setAttribute('aria-hidden', 'true')
      element.hidden = true
    }
    const host = view.dom.parentElement!
    host.append(this.dom, this.line)
    const { signal } = this.stop
    host.addEventListener('pointermove', (event) => this.hover(event), { signal })
    host.addEventListener('pointerleave', () => this.point(null), { signal })
    this.dom.addEventListener('pointerdown', (event) => this.down(event), { signal })
    // Otherwise the browser selects text on the way.
    this.dom.addEventListener('mousedown', (event) => event.preventDefault(), { signal })
    this.dom.addEventListener('pointermove', (event) => this.follow(event), { signal })
    this.dom.addEventListener('pointerup', () => this.up(), { signal })
    this.dom.addEventListener('pointercancel', () => this.cancel(), { signal })
    window.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !this.drag) return
      event.preventDefault()
      event.stopPropagation()
      this.cancel()
    }, { signal, capture: true })
    window.addEventListener('resize', () => this.show(), { signal })
    this.resize = new ResizeObserver(() => this.show())
    this.resize.observe(view.dom)
  }

  update(_: EditorView, before: EditorState): void {
    if (before.doc !== this.view.state.doc) {
      // Someone typed, or the page changed under the pointer.
      this.hovered = null
      if (this.drag) this.cancel()
    }
    this.show()
  }

  destroy(): void {
    this.cancel()
    this.stop.abort()
    this.resize.disconnect()
    this.dom.remove()
    this.line.remove()
  }

  private hover(event: PointerEvent): void {
    if (this.drag || event.pointerType === 'touch') return
    const { clientX: x, clientY: y } = event
    // On the way to the handle the pointer crosses the elements around.
    if (this.position !== null && !this.dom.hidden) {
      const { left, top, bottom } = this.dom.getBoundingClientRect()
      const element = rectOf(this.view, this.position)
      if (element && x >= left - 4 && x <= element.left && y >= Math.min(top, element.top) && y <= Math.max(bottom, Math.min(element.bottom, element.top + 60))) return
    }
    this.point(elementAt(this.view, event.target as Element))
  }

  private point(position: number | null): void {
    if (position === this.hovered || this.drag) return
    this.hovered = position
    this.show()
  }

  private show(): void {
    if (this.drag) return
    const { selection, doc } = this.view.state
    const chosen = selection instanceof NodeSelection && movable(doc, selection.from) ? selection.from : null
    const over = this.hovered
    // Within the selected element, its own handle stays.
    const inside = over !== null && chosen !== null && over >= chosen && over < selection.to
    this.position = over === null || inside ? chosen : over
    const rect = this.position === null ? null : rectOf(this.view, this.position)
    this.dom.hidden = !rect
    if (!rect) return
    const around = (this.dom.offsetParent ?? this.view.dom).getBoundingClientRect()
    this.dom.style.left = `${Math.max(rect.left - around.left - WIDTH - 4, 0)}px`
    this.dom.style.top = `${rect.top - around.top}px`
  }

  private down(event: PointerEvent): void {
    if (event.button !== 0 || this.position === null || this.drag) return
    this.dom.setPointerCapture(event.pointerId)
    const { clientX: x, clientY: y } = event
    this.drag = { position: this.position, startX: x, startY: y, x, y, moving: false, place: null, tab: null, since: 0, frame: 0 }
  }

  private follow(event: PointerEvent): void {
    const { drag } = this
    if (!drag) return
    drag.x = event.clientX
    drag.y = event.clientY
    if (drag.moving || Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 5) return
    drag.moving = true
    this.select(drag.position)
    this.dom.classList.add('dragging')
    const step = () => {
      this.step(drag)
      if (this.drag === drag) drag.frame = requestAnimationFrame(step)
    }
    step()
  }

  /** Looks at what is under the pointer again and again, because the page scrolls and tabs open while it rests. */
  private step(drag: Drag): void {
    const { view } = this
    const speed = drag.y < SCROLL_ZONE ? drag.y - SCROLL_ZONE : Math.max(0, drag.y - window.innerHeight + SCROLL_ZONE)
    if (speed !== 0) window.scrollBy(0, speed / 5)

    const tab = document.elementFromPoint(drag.x, drag.y)?.closest<HTMLElement>('[data-tab]') ?? null
    if (tab !== drag.tab) Object.assign(drag, { tab, since: performance.now() })
    else if (tab && performance.now() - drag.since > HOLD && view.dom.contains(tab) && view.state.doc.nodeAt(drag.position)!.type.name !== 'tab') {
      const group = groupOf(view, tab)
      if (group !== null && tab.getAttribute('aria-pressed') !== 'true') openTab(view, group, Number(tab.dataset.tab))
      drag.tab = null
    }

    const page = view.dom.getBoundingClientRect()
    const over = drag.x >= page.left - WIDTH && drag.x <= page.right && drag.y >= page.top && drag.y <= page.bottom
    const place = over ? placeAt(view, drag.position, drag.x, drag.y) : null
    drag.place = place && moveElementTo(drag.position, place.position)(view.state) ? place : null
    this.line.hidden = !drag.place
    if (!drag.place) return
    const around = (this.line.offsetParent ?? view.dom).getBoundingClientRect()
    const { left, top, width, height } = drag.place.line
    Object.assign(this.line.style, { left: `${left - around.left}px`, top: `${top - around.top}px`, width: `${width}px`, height: `${height}px` })
  }

  private up(): void {
    const { drag, view } = this
    if (!drag) return
    if (drag.moving) this.step(drag)
    this.cancel()
    if (!drag.moving) this.select(drag.position)
    else if (drag.place) {
      const before = view.state
      this.hovered = null
      moveElementTo(drag.position, drag.place.position)(before, view.dispatch)
      this.moved(before, view.state, drag.position)
    }
    view.focus()
  }

  private cancel(): void {
    if (!this.drag) return
    cancelAnimationFrame(this.drag.frame)
    this.drag = null
    this.line.hidden = true
    this.dom.classList.remove('dragging')
    this.show()
  }

  private select(position: number): void {
    const { state } = this.view
    this.view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, position)))
  }
}

function rectOf(view: EditorView, position: number): DOMRect | null {
  const dom = view.nodeDOM(position)
  if (!(dom instanceof HTMLElement)) return null
  let rect = dom.getBoundingClientRect()
  // What an own element shows can float beside the text, which leaves nothing around it.
  const inner = rect.height === 0 && dom.classList.contains('ws-held') ? dom.querySelector('.ws-own > *') : null
  if (inner) rect = inner.getBoundingClientRect()
  return rect.height > 0 || rect.width > 0 ? rect : null
}

/** The innermost element that can be moved around a part of the screen. */
function elementAt(view: EditorView, target: Element): number | null {
  if (target === view.dom || !view.dom.contains(target)) return null
  const { doc } = view.state
  const inner = view.posAtDOM(target, 0)
  const $inner = doc.resolve(Math.min(inner, doc.content.size))
  // An element without text of its own is after its position.
  if ($inner.nodeAfter && !$inner.nodeAfter.isInline && view.nodeDOM(inner)?.contains(target) && movable(doc, inner)) return inner
  for (let depth = $inner.depth; depth > 0; depth--) {
    if (view.nodeDOM($inner.before(depth))?.contains(target) && movable(doc, $inner.before(depth))) return $inner.before(depth)
  }
  return null
}

function groupOf(view: EditorView, tab: HTMLElement): number | null {
  const group = tab.closest('.ws-tabs')
  let found: number | null = null
  view.state.doc.descendants((node, position) => {
    if (node.type.name === 'tabs' && view.nodeDOM(position) === group) found = position
    return found === null && !node.inlineContent
  })
  return found
}

/** Where a dragged element would land: in the innermost element under the pointer that can hold it. */
function placeAt(view: EditorView, dragged: number, x: number, y: number): Place | null {
  const { doc } = view.state
  const { type } = doc.nodeAt(dragged)!

  const within = (parent: Node, start: number): Place | null => {
    if (parent.inlineContent || PARTS_OF_TABLES.includes(parent.type.name)) return null
    const fits = parent.canReplaceWith(0, 0, type)
    const children: { position: number; node: Node; rect: DOMRect }[] = []
    parent.forEach((node, offset, index) => {
      const position = start + offset
      const rect = parent.type.name === 'tabs' && type.name === 'tab' ? buttonOf(view, start - 1, index) : rectOf(view, position)
      if (rect) children.push({ position, node, rect })
    })
    // Between two elements there is always some space, which belongs to neither.
    for (const { position, node, rect } of children) {
      if (position === dragged || node.type.name === type.name && node.type.name === 'tab' || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue
      const inner = within(node, position + 1)
      if (inner) return inner
    }
    if (!fits || children.length === 0) return null
    const distance = ({ rect }: { rect: DOMRect }) => Math.hypot(Math.max(rect.left - x, 0, x - rect.right), Math.max(rect.top - y, 0, y - rect.bottom))
    const nearest = children.reduce((best, child) => (distance(child) < distance(best) ? child : best))
    const { rect, position, node } = nearest
    const inRow = ['columns', 'gallery', 'tabs'].includes(parent.type.name)
      && children.some((other) => other !== nearest && other.rect.top < rect.bottom && rect.top < other.rect.bottom)
    const after = inRow ? x > rect.left + rect.width / 2 : y > rect.top + rect.height / 2
    return {
      position: after ? position + node.nodeSize : position,
      line: inRow
        ? { left: (after ? rect.right + 2 : rect.left - 6), top: rect.top, width: 4, height: rect.height }
        : { left: rect.left, top: (after ? rect.bottom + 2 : rect.top - 6), width: rect.width, height: 4 },
    }
  }
  return within(doc, 0)
}

function buttonOf(view: EditorView, group: number, index: number): DOMRect | null {
  const dom = view.nodeDOM(group)
  return dom instanceof HTMLElement ? dom.querySelector(`:scope > .ws-tablist > [data-tab="${index}"]`)?.getBoundingClientRect() ?? null : null
}
