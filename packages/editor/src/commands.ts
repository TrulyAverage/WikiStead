import { checkSetting, checkValue, type ElementDeclaration, type ElementNode, hasForbiddenCharacters, LIMITS, type Mark, OWN_LIMITS, type Settings } from '@wikistead/document'
import { setBlockType, toggleMark as toggle, wrapIn as wrap } from 'prosemirror-commands'
import { Fragment, type Node, type NodeType, type Schema } from 'prosemirror-model'
import { liftListItem, sinkListItem, wrapInList } from 'prosemirror-schema-list'
import { type Command, type EditorState, NodeSelection, Selection, TextSelection, type Transaction } from 'prosemirror-state'
import { toNode } from './convert.ts'
import { markName, registryOf, settingsIn, typeOf } from './schema.ts'

export interface Around {
  type: string
  position: number
}

/** The elements around the selection, outermost first. A selected element is the last one. */
export function elementsAround({ selection }: EditorState): Around[] {
  const { $from } = selection
  const depth = $from.sharedDepth(selection.to)
  const result: Around[] = []
  for (let level = 1; level <= depth; level++) result.push({ type: typeOf($from.node(level)), position: $from.before(level) })
  if (selection instanceof NodeSelection) result.push({ type: typeOf(selection.node), position: selection.from })
  return result
}

/** What moving, copying and removing apply to if nothing is named: a list item or table row instead of the text in it. */
export function currentElement(state: EditorState): number | null {
  const around = elementsAround(state)
  const last = around.at(-1)
  if (!last) return null
  if (state.selection instanceof NodeSelection) return state.selection.node.isInline ? around.at(-2)?.position ?? null : last.position
  const parent = around.at(-2)
  if (last.type === 'tableCell') return parent!.position
  return parent?.type === 'listItem' && state.doc.resolve(last.position).index() === 0 ? parent.position : last.position
}

const declarationOf = (schema: Schema, type: string) => registryOf(schema).get(type)!

/** Finishes a command, unless its result would be nested deeper than a page may be. */
function finish(tr: Transaction, dispatch: ((tr: Transaction) => void) | undefined): boolean {
  if (tooDeep(tr)) return false
  dispatch?.(tr.scrollIntoView())
  return true
}

export function tooDeep(tr: Transaction): boolean {
  let start = Infinity
  let end = -1
  for (const [index, map] of tr.mapping.maps.entries()) {
    const rest = tr.mapping.slice(index + 1)
    map.forEach((_, __, from, to) => {
      start = Math.min(start, rest.map(from, -1))
      end = Math.max(end, rest.map(to, 1))
    })
  }
  let deep = false
  if (end >= start) {
    tr.doc.nodesBetween(Math.max(0, start), Math.min(end, tr.doc.content.size), (node, position) => {
      if (!deep && !node.isText && tr.doc.resolve(position).depth + 1 > LIMITS.depth) deep = true
      return !deep
    })
  }
  return deep
}

/** Runs a command from a library with the same check. */
const checked = (command: Command, change?: (tr: Transaction) => void): Command => (state, dispatch) => {
  let done = false
  command(state, (tr) => {
    change?.(tr)
    done = finish(tr, dispatch)
  })
  return done
}

/** A new element without content, but with the settings it cannot do without. Null if they have to be chosen first. */
export function newElement(declaration: ElementDeclaration, schema: Schema, settings: Settings = {}, number = 1): ElementNode | null {
  const { type, content } = declaration
  const all: Settings = { ...settings }
  for (const [name, setting] of Object.entries(declaration.settings)) {
    if (!('required' in setting) || !setting.required || name in all) continue
    if (setting.kind !== 'text') return null
    all[name] = number > 1 ? `Title ${number}` : 'Title'
  }
  if (typeof content !== 'object') return { type, settings: all }
  const parts = { list: 1, table: 3 }[type] ?? 2
  const children: ElementNode[] = []
  for (let part = 1; part <= parts; part++) {
    const child = newElement(declarationOf(schema, content.only[0]!), schema, {}, part)
    if (!child) return null
    children.push(child)
  }
  return { type, settings: all, children }
}

export const insertElement = (type: string, settings?: Settings): Command => (state, dispatch) => {
  const { schema, selection } = state
  const declaration = declarationOf(schema, type)
  const element = newElement(declaration, schema, settings)
  if (!element) return false
  const node = toNode(element, schema)
  if (declaration.placement !== 'inline') return insertBlocks(state, [node], false, dispatch)
  const { $from, $to } = selection
  if (!$from.sameParent($to) || !$from.parent.inlineContent || !$from.parent.canReplaceWith($from.index(), $to.indexAfter(), node.type)) return false
  const tr = state.tr.replaceSelectionWith(node, false)
  if (type !== 'break') tr.setSelection(NodeSelection.create(tr.doc, selection.from)).setMeta('added', type)
  return finish(tr, dispatch)
}

/** Adds elements below the current one. An image next to a selected image of a gallery joins it. */
export const insertNodes = (elements: ElementNode[], { keepSelection = false } = {}): Command => (state, dispatch) =>
  insertBlocks(state, elements.map((element) => toNode(element, state.schema)), keepSelection, dispatch)

function insertBlocks(state: EditorState, nodes: Node[], keepSelection: boolean, dispatch: ((tr: Transaction) => void) | undefined): boolean {
  const { selection } = state
  const { $from, $to } = selection
  const content = Fragment.from(nodes)
  const { tr } = state
  let at: number | null = null
  const { parent } = $from
  if (!keepSelection && selection.empty && parent.type.name === 'paragraph' && parent.content.size === 0 && $from.node(-1).canReplace($from.index(-1), $from.indexAfter(-1), content)) {
    at = $from.before()
    tr.replaceWith(at, $from.after(), content)
  } else {
    // A selected element, everything, or a place between two elements.
    if (!$to.parent.inlineContent && $to.parent.canReplace($to.indexAfter(), $to.indexAfter(), content)) at = $to.pos
    for (let depth = $to.depth; at === null && depth > 0; depth--) {
      const index = $to.indexAfter(depth - 1)
      if ($to.node(depth - 1).canReplace(index, index, content)) at = $to.after(depth)
    }
    if (at === null) return false
    tr.insert(at, content)
  }
  if (!keepSelection) tr.setSelection(inside(tr.doc, at))
  return finish(tr, dispatch)
}

/** Adds an element at the end of another one. The selection only follows if it was there. */
export const appendTo = (position: number, element: ElementNode): Command => (state, dispatch) => {
  const parent = state.doc.nodeAt(position)
  if (!parent || parent.isText) return false
  const node = toNode(element, state.schema)
  if (!parent.canReplaceWith(parent.childCount, parent.childCount, node.type)) return false
  const { from, to } = state.selection
  const end = position + parent.nodeSize - 1
  const tr = state.tr.insert(end, node)
  if (from >= position && to <= end + 1) tr.setSelection(NodeSelection.create(tr.doc, end))
  return finish(tr, dispatch)
}

/** The cursor in the first text of an element, or the element itself if it has none. */
function inside(doc: Node, position: number): Selection {
  const node = doc.nodeAt(position)!
  if (!node.isLeaf) {
    const found = Selection.findFrom(doc.resolve(position + 1), 1, true)
    if (found && found.to < position + node.nodeSize) return found
  }
  return NodeSelection.create(doc, position)
}

/** Changes settings of the element at a position. Does nothing if one of the values is not allowed. */
export const changeSettings = (position: number, change: Settings): Command => (state, dispatch) => {
  const node = state.doc.nodeAt(position)
  if (!node || node.isText) return false
  const { settings: declared, own } = declarationOf(state.schema, typeOf(node))
  const settings = { ...settingsIn(node) }
  for (const [name, value] of Object.entries(change)) {
    const field = own?.fields.find((field) => field.name === name)
    if (field) {
      if (typeof value !== 'string' || value.length > OWN_LIMITS.valueLength || hasForbiddenCharacters(value) || checkValue(field, value) !== null) return false
    } else if (!Object.hasOwn(declared, name) || checkSetting(declared[name]!, value) !== null) return false
    if (value === (field ? field.start : declared[name]!.default)) delete settings[name]
    else settings[name] = value
  }
  dispatch?.(state.tr.setNodeAttribute(position, 'settings', settings))
  return true
}

export const setBlock = (type: 'paragraph' | 'heading' | 'code', settings: Settings = {}): Command => (state, dispatch) => {
  const { tr, selection, schema } = state
  if (!setBlockType(schema.nodes[type]!, { settings })(state) || !convertBlocks(tr, selection.from, selection.to, schema.nodes[type]!, settings)) return false
  return finish(tr, dispatch)
}

/** Changes the kind of text blocks without joining words. Null if something in them, such as a footnote, would be lost. */
export function convertBlocks(tr: Transaction, from: number, to: number, type: NodeType, settings: Settings): Transaction | null {
  const lineBreak = type.schema.nodes.break!
  const lines: number[] = []
  let fits = true
  // A new line, a break and a space are of the same size, so all positions stay right.
  tr.doc.nodesBetween(from, to, (node, position) => {
    if (!node.isTextblock) return true
    fits &&= fitWords(tr, position, type)
    if (node.type.spec.code && type.contentMatch.matchType(lineBreak)) for (const { index } of node.textContent.matchAll(/\n/g)) lines.push(position + 1 + index)
    return false
  })
  if (!fits) return null
  tr.setBlockType(from, to, type, { settings })
  // Only now is there room for breaks.
  for (const at of lines) tr.replaceWith(at, at + 1, lineBreak.create())
  return tr
}

/** Gives new lines the form that another kind of text block has for them. False if it has none for something else. */
export function fitWords(tr: Transaction, position: number, type: NodeType): boolean {
  const { schema } = type
  const node = tr.doc.nodeAt(position)!
  const put = (at: number, text: string) => tr.replaceWith(at, at + 1, schema.text(text))
  const breaks = type.contentMatch.matchType(schema.nodes.break!) !== null
  let fits = true
  node.forEach((child, offset) => {
    const at = position + 1 + offset
    if (child.type.name === 'break') {
      if (!breaks) put(at, type.spec.code ? '\n' : ' ')
    } else if (!child.isText) fits &&= type.contentMatch.matchType(child.type) !== null
    else if (!type.spec.code && !breaks) for (const { index } of child.text!.matchAll(/\n/g)) put(at + index, ' ')
  })
  return fits
}

export const toggleMark = (type: Mark['type'], attributes?: { href: string }): Command => (state, dispatch) =>
  toggle(state.schema.marks[markName(type)]!, attributes)(state, dispatch)

export interface Formats {
  marks: ReadonlySet<Mark['type']>
  /** The kind of text at the cursor. */
  block: string | null
  level: number | null
  list: 'plain' | 'ordered' | null
}

/** What applies to the text at the cursor, or to all of the selected text. */
export function formatsOf(state: EditorState): Formats {
  const { selection, schema, doc } = state
  const { $from, from, to, empty } = selection
  const marks = new Set<Mark['type']>()
  for (const type of ['bold', 'italic', 'strike', 'code', 'link'] as const) {
    const mark = schema.marks[markName(type)]!
    if (empty) {
      if (mark.isInSet(state.storedMarks ?? $from.marks())) marks.add(type)
      continue
    }
    let all = true
    let some = false
    doc.nodesBetween(from, to, (node) => {
      if (!node.isText) return
      some = true
      if (!mark.isInSet(node.marks)) all = false
    })
    if (some && all) marks.add(type)
  }
  const block = $from.parent.isTextblock && $from.sameParent(selection.$to) ? $from.parent : null
  const list = elementsAround(state).findLast(({ type }) => type === 'list')
  return {
    marks, block: block?.type.name ?? null, level: block?.type.name === 'heading' ? Number(settingsIn(block).level ?? 2) : null,
    list: list ? (settingsIn(doc.nodeAt(list.position)!).ordered ? 'ordered' : 'plain') : null,
  }
}

/** Turns text into a list, a list into the other kind, and a list of the same kind back into text. */
export const toggleList = (ordered: boolean): Command => (state, dispatch) => {
  const { list, listItem } = state.schema.nodes
  const around = elementsAround(state).findLast(({ type }) => type === 'list')
  if (!around) return checked(wrapInList(list!, { settings: ordered ? { ordered } : {} }))(state, dispatch)
  if (Boolean(settingsIn(state.doc.nodeAt(around.position)!).ordered) === ordered) return checked(liftListItem(listItem!))(state, dispatch)
  dispatch?.(state.tr.setNodeAttribute(around.position, 'settings', ordered ? { ordered } : {}))
  return true
}

export const outdent: Command = (state, dispatch) => checked(liftListItem(state.schema.nodes.listItem!))(state, dispatch)

/** The library gives the inner list no settings, so it would always have bullets. */
export const indent: Command = (state, dispatch) => {
  const outer = elementsAround(state).findLast(({ type }) => type === 'list')
  const ordered = outer && settingsIn(state.doc.nodeAt(outer.position)!).ordered
  return checked(sinkListItem(state.schema.nodes.listItem!), (tr) => {
    if (!ordered) return
    const { $from } = tr.selection
    for (let depth = $from.depth; depth > 0; depth--) {
      const node = $from.node(depth)
      if (node.type.name !== 'list') continue
      if (Object.keys(settingsIn(node)).length === 0) tr.setNodeAttribute($from.before(depth), 'settings', { ordered: true })
      return
    }
  })(state, dispatch)
}

export const wrapIn = (type: 'quote' | 'box' | 'collapsible'): Command => (state, dispatch) =>
  checked(wrap(state.schema.nodes[type]!, { settings: newElement(declarationOf(state.schema, type), state.schema)!.settings }))(state, dispatch)

export const selectAround: Command = (state, dispatch) => {
  const around = elementsAround(state)
  const next = state.selection instanceof NodeSelection ? around.at(-2) : around.at(-1)
  if (!next) return false
  dispatch?.(state.tr.setSelection(NodeSelection.create(state.doc, next.position)).scrollIntoView())
  return true
}

/** Puts the selection of a moved element where it was in relation to the element. */
function follow(tr: Transaction, before: Selection, from: number, to: number): void {
  if (before instanceof NodeSelection) tr.setSelection(NodeSelection.create(tr.doc, before.from - from + to))
  else tr.setSelection(TextSelection.create(tr.doc, before.anchor - from + to, before.head - from + to))
}

/** Moves an element past its neighbor. At the edge of its container it moves out, unless it is a part of the container, such as a tab. */
export const moveElement = (direction: 'up' | 'down', at?: number): Command => (state, dispatch) => {
  const position = at ?? currentElement(state)
  if (position === null) return false
  const $position = state.doc.resolve(position)
  const node = $position.nodeAfter!
  const { parent } = $position
  const index = $position.index()
  const { tr } = state
  const neighbor = parent.maybeChild(direction === 'up' ? index - 1 : index + 1)
  let target: number
  if (neighbor) {
    const from = direction === 'up' ? position - neighbor.nodeSize : position
    tr.replaceWith(from, from + node.nodeSize + neighbor.nodeSize, direction === 'up' ? [node, neighbor] : [neighbor, node])
    target = direction === 'up' ? from : from + neighbor.nodeSize
  } else {
    if (declarationOf(state.schema, typeOf(node)).placement === 'child') return false
    // Out of a column means out of all columns.
    let depth = $position.depth
    while (depth > 0 && declarationOf(state.schema, typeOf($position.node(depth))).placement === 'child') depth--
    if (depth === 0) return false
    const outside = direction === 'up' ? $position.before(depth) : $position.after(depth)
    if (direction === 'down') {
      tr.insert(outside, node)
      takeOut(tr, position)
      target = tr.mapping.slice(1).map(outside)
    } else {
      takeOut(tr, position)
      tr.insert(outside, node)
      target = outside
    }
  }
  const { selection } = state
  if (selection.from >= position && selection.to <= position + node.nodeSize) follow(tr, selection, position, target)
  else tr.setSelection(NodeSelection.create(tr.doc, target))
  return finish(tr, dispatch)
}

/** Moves the element at one position to another position between elements. */
export const moveElementTo = (from: number, to: number): Command => (state, dispatch) => {
  const node = state.doc.nodeAt(from)
  if (!node || node.isInline || (to >= from && to <= from + node.nodeSize)) return false
  const $to = state.doc.resolve(to)
  if (!$to.parent.canReplaceWith($to.index(), $to.index(), node.type) || $to.textOffset > 0) return false
  const { tr } = state
  tr.insert(to, node)
  removeAt(tr, tr.mapping.map(from))
  tr.setSelection(NodeSelection.create(tr.doc, tr.mapping.slice(1).map(to)))
  return finish(tr, dispatch)
}

/** Says where the element that was at a position went, for people who cannot see it. Empty if it did not move. */
export function describeMove(before: EditorState, after: EditorState, position: number): string {
  const node = before.doc.nodeAt(position)
  let found = -1
  after.doc.descendants((other, at) => {
    // The same content can stand in two places, but only one of them has the selection.
    if (other === node && at <= after.selection.from && after.selection.to <= at + other.nodeSize) found = at
    return found < 0
  })
  if (!node || found < 0) return ''
  const [$from, $to] = [before.doc.resolve(position), after.doc.resolve(found)]
  const name = (node: Node) => declarationOf(node.type.schema, typeOf(node)).label
  const what = `${name(node)} moved`
  const { parent } = $to
  // The last paragraph is only a place to go on writing.
  const last = parent.lastChild!
  const spare = $to.depth === 0 && last !== node && last.type.name === 'paragraph' && last.content.size === 0 ? 1 : 0
  const place = `now ${$to.index() + 1} of ${parent.childCount - spare}`
  const sameParent = $from.depth === $to.depth && Array.from({ length: $from.depth }, (_, depth) => $from.index(depth)).every((index, depth) => index === $to.index(depth))
  if (sameParent) return $from.index() === $to.index() ? '' : `${what} ${$to.index() < $from.index() ? 'up' : 'down'}, ${place}`
  if ($to.depth < $from.depth) return `${what} out of ${name($from.parent)}`
  return `${what} into ${name(parent)}, ${place}`
}

/** Deletes a node. Its parent keeps an empty paragraph if nothing else is left. */
function takeOut(tr: Transaction, position: number): void {
  const $position = tr.doc.resolve(position)
  const end = position + $position.nodeAfter!.nodeSize
  if ($position.parent.childCount === 1) tr.replaceWith(position, end, tr.doc.type.schema.nodes.paragraph!.create())
  else tr.delete(position, end)
}

/** Removes an element, together with a parent that cannot be without it. */
export const removeElement: Command = (state, dispatch) => removeElementAt(null)(state, dispatch)

export const removeElementAt = (at: number | null): Command => (state, dispatch) => {
  const position = at ?? currentElement(state)
  if (position === null) return false
  const { tr } = state
  const left = removeAt(tr, position)
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(left + 1, tr.doc.content.size)), -1))
  return finish(tr, dispatch)
}

/** Deletes the element at a position, or its parent if the parent cannot be without it. Returns where that was. */
export function removeAt(tr: Transaction, position: number): number {
  let $position = tr.doc.resolve(position)
  while ($position.depth > 0 && $position.parent.childCount === 1 && typeof declarationOf(tr.doc.type.schema, typeOf($position.parent)).content === 'object') {
    position = $position.before()
    $position = tr.doc.resolve(position)
  }
  takeOut(tr, position)
  return position
}

export const duplicateElement: Command = (state, dispatch) => duplicateElementAt(null)(state, dispatch)

export const duplicateElementAt = (at: number | null): Command => (state, dispatch) => {
  const position = at ?? currentElement(state)
  if (position === null) return false
  const node = state.doc.nodeAt(position)!
  const { tr } = state
  tr.insert(position + node.nodeSize, node)
  if (at === null && !(state.selection instanceof NodeSelection)) follow(tr, state.selection, position, position + node.nodeSize)
  else tr.setSelection(NodeSelection.create(tr.doc, position + node.nodeSize))
  return finish(tr, dispatch)
}

/** Adds a part, such as a tab, behind the part with the cursor or at the end. The position is that of the parent or of a part. */
export const addChild = (at: number): Command => (state, dispatch) => {
  let position = at
  const partOf = (position: number) => {
    const node = state.doc.nodeAt(position)
    const content = node && !node.isText && declarationOf(state.schema, typeOf(node)).content
    return content && typeof content === 'object' ? content : null
  }
  if (!partOf(position)) {
    const $position = state.doc.resolve(position)
    if ($position.depth === 0) return false
    position = $position.before()
  }
  const content = partOf(position)
  const parent = state.doc.nodeAt(position)!
  if (!content || parent.type.name === 'table' || parent.type.name === 'tableRow') return false
  const titles = parent.children.map((child) => settingsIn(child).title)
  let number = parent.childCount + 1
  while (titles.includes(`Title ${number}`)) number++
  const child = newElement(declarationOf(state.schema, content.only[0]!), state.schema, {}, number)
  if (!child) return false
  const { $from } = state.selection
  const depth = state.doc.resolve(position).depth + 1
  const here = $from.depth >= depth && $from.before(depth) === position
  const target = !here ? position + parent.nodeSize - 1 : $from.depth > depth ? $from.after(depth + 1) : state.selection.to
  const { tr } = state
  tr.insert(target, toNode(child, state.schema))
  tr.setSelection(inside(tr.doc, target))
  return finish(tr, dispatch)
}
