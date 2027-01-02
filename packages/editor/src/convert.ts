import { type ElementNode, isText, type Mark, normalizeDocument, type PageDocument, type PageNode, removeForbiddenCharacters, type TextNode } from '@wikistead/document'
import type { Node, Schema } from 'prosemirror-model'
import { markName, markType, nodeFor, registryOf, typeOf } from './schema.ts'

/** Turns a page into a document for the visual editor. */
export function toEditor(document: PageDocument, schema: Schema): Node {
  const { children } = normalizeDocument(document, registryOf(schema))
  return schema.nodes.doc!.createAndFill(null, children.map((node) => toNode(node, schema)))!
}

/** Turns one element into its form in the editor. It must be in canonical form. */
export function toNode(node: PageNode, schema: Schema): Node {
  if (isText(node)) {
    return schema.text(node.text, node.marks?.map((mark) => schema.marks[markName(mark.type)]!.create(mark.type === 'link' ? { href: mark.href } : null)))
  }
  const children = (node.children ?? []).map((child) => toNode(child, schema))
  const { type, attrs } = nodeFor(schema, node.type, children.length > 0)
  return type.createAndFill({ ...attrs, settings: node.settings ?? {} }, children)!
}

export interface FromEditor {
  document: PageDocument
  /** Where the element at a path begins, or the closest one around it. Paths are child indexes in `document`. */
  positionOf(path: number[]): number | null
  /** The path of the innermost element at a position. */
  pathAt(position: number): number[]
}

interface Place {
  from: number
  to: number
}

/** Turns the content of the editor into a page in canonical form. */
export function fromEditor(doc: Node): FromEditor {
  const places = new Map<PageNode, Place>()
  const registry = registryOf(doc.type.schema)

  const read = (node: Node, position: number, allowsBreaks: boolean): PageNode => {
    if (node.isText) return toText(node)
    if (node.type.name === 'break' && !allowsBreaks) return { type: 'text', text: ' ' }
    const element: ElementNode = { type: typeOf(node), settings: node.attrs.settings }
    places.set(element, { from: position, to: position + node.nodeSize })
    if (!node.isLeaf) element.children = readAll(node, position + 1, allowsBreaks && registry.get(typeOf(node))?.allowsBreaks !== false)
    return element
  }
  const readAll = (parent: Node, start: number, allowsBreaks: boolean) => {
    const children: PageNode[] = []
    parent.forEach((child, offset) => children.push(read(child, start + offset, allowsBreaks)))
    return children
  }

  const draft: PageDocument = { version: 1, children: readAll(doc, 0, true) as ElementNode[] }
  const document = normalizeDocument(draft, registry, (result, source) => {
    const place = places.get(source)
    if (!place) return
    // Joined lists reach from the first to the last.
    places.set(result, { from: places.get(result)?.from ?? place.from, to: place.to })
  })
  return {
    document,
    positionOf(path) {
      let found: number | null = null
      let children: PageNode[] | undefined = document.children
      for (const index of path) {
        const node: PageNode | undefined = children?.[index]
        const place = node && places.get(node)
        if (!node || !place) break
        found = place.from
        children = isText(node) ? undefined : node.children
      }
      return found
    },
    pathAt(position) {
      const path: number[] = []
      let children: PageNode[] | undefined = document.children
      while (children) {
        let index = children.findIndex((node) => within(places.get(node), position))
        // Next to an empty paragraph, the element before it is the closest.
        if (index < 0 && path.length === 0) index = children.findLastIndex((node) => (places.get(node)?.from ?? Infinity) <= position)
        const node: PageNode | undefined = children[index]
        if (!node || isText(node) || registry.get(node.type)?.placement === 'inline') break
        path.push(index)
        children = within(places.get(node), position) ? node.children : undefined
      }
      return path
    },
  }
}

const within = (place: Place | undefined, position: number) => place !== undefined && place.from <= position && position < place.to

function toText(node: Node): TextNode {
  const text: TextNode = { type: 'text', text: removeForbiddenCharacters(node.text!) }
  if (node.marks.length > 0) text.marks = node.marks.map((mark) => ({ type: markType(mark.type.name), ...mark.attrs }) as Mark)
  return text
}
