import type { Node } from 'prosemirror-model'
import { Plugin, type Transaction } from 'prosemirror-state'
import { ReplaceStep } from 'prosemirror-transform'
import { removeAt } from './commands.ts'
import { registryOf, settingsIn, typeOf } from './schema.ts'

/**
 * Repairs what the page format does not allow: neighboring lists of one kind, rows of different length, and parts that
 * ProseMirror made to fill a gap, which have no title or picture.
 */
export function keepShape(): Plugin {
  return new Plugin({
    appendTransaction(transactions, _, state) {
      if (!transactions.some((tr) => tr.docChanged && !onlyText(tr))) return null
      const { tr } = state
      const repairs: ((tr: Transaction) => void)[] = []
      const look = (parent: Node, start: number) => {
        if (parent.inlineContent) return
        if (parent.type.name === 'table') return padRows(parent, start, repairs)
        parent.forEach((node, offset, index) => {
          const position = start + offset
          if (index > 0 && sameList(parent.child(index - 1), node)) repairs.push((tr) => tr.join(position))
          if (node.type.name === 'image' && !settingsIn(node).file) return void repairs.push((tr) => removeAt(tr, position))
          if (needsTitle(node)) repairs.push((tr) => tr.setNodeAttribute(position, 'settings', { ...settingsIn(node), title: parent.childCount > 1 ? `Title ${index + 1}` : 'Title' }))
          look(node, position + 1)
        })
      }
      look(state.doc, 0)
      // They are listed in reading order. From the end, so that earlier positions stay right.
      for (const repair of repairs.toReversed()) repair(tr)
      return tr.docChanged ? tr : null
    },
  })
}

const needsTitle = (node: Node) => {
  const title = registryOf(node.type.schema).get(typeOf(node))?.settings.title
  return title !== undefined && 'required' in title && title.required === true && !settingsIn(node).title
}

const sameList = (first: Node, second: Node) =>
  first.type.name === 'list' && second.type.name === 'list' && Boolean(settingsIn(first).ordered) === Boolean(settingsIn(second).ordered)

function padRows(table: Node, start: number, repairs: ((tr: Transaction) => void)[]): void {
  const width = Math.max(...table.children.map((row) => row.childCount))
  table.forEach((row, offset) => {
    if (row.childCount === width) return
    const cells = Array.from({ length: width - row.childCount }, () => table.type.schema.nodes.tableCell!.create())
    const end = start + offset + row.nodeSize - 1
    repairs.push((tr) => tr.insert(end, cells))
  })
}

/** Typing and deleting within one paragraph, which happens far more often than anything else. */
function onlyText(tr: Transaction): boolean {
  return tr.steps.every((step, index) => {
    if (!(step instanceof ReplaceStep) || step.slice.openStart > 0 || step.slice.openEnd > 0 || !step.slice.content.content.every((node) => node.isInline)) return false
    const doc = tr.docs[index]!
    return doc.resolve(step.from).sameParent(doc.resolve(step.to)) && doc.resolve(step.from).parent.inlineContent
  })
}
