import { createSlugger } from '@wikistead/render'
import { closeHistory } from 'prosemirror-history'
import type { Node } from 'prosemirror-model'
import { type Command, type EditorState, TextSelection, type Transaction } from 'prosemirror-state'
import { settingsIn } from './schema.ts'

export interface LinkRange {
  from: number
  to: number
  href: string
}

/** The link with the cursor or the whole selection in it. */
export function linkAt({ selection, schema }: EditorState): LinkRange | null {
  const { $from, $to, empty } = selection
  if (!(selection instanceof TextSelection) || !$from.sameParent($to)) return null
  const type = schema.marks.linkMark!
  const start = $from.start()
  const links: LinkRange[] = []
  $from.parent.forEach((node, offset) => {
    const href = type.isInSet(node.marks)?.attrs.href as string | undefined
    const last = links.at(-1)
    if (href === undefined) return
    if (last?.to === start + offset && last.href === href) last.to += node.nodeSize
    else links.push({ from: start + offset, to: start + offset + node.nodeSize, href })
  })
  return links.find(({ from, to }) => from <= $from.pos && $to.pos <= to && (!empty || $from.pos < to || $from.parentOffset === $from.parent.content.size)) ?? null
}

/** A link is undone apart from the text typed before it, also in a footnote. */
const alone = (tr: Transaction) => closeHistory(tr.setMeta('alone', true).scrollIntoView())

/** Links the selected text, changes the link at the cursor, or adds a link with a text of its own. */
export const setLink = (href: string, text: string): Command => (state, dispatch) => {
  const { selection, schema, tr } = state
  const mark = schema.marks.linkMark!.create({ href })
  const current = linkAt(state)
  if (current) {
    dispatch?.(alone(tr.removeMark(current.from, current.to, schema.marks.linkMark).addMark(current.from, current.to, mark)))
    return true
  }
  const { $from, from, to, empty } = selection
  if (empty) {
    if (!$from.parent.inlineContent || !$from.parent.type.allowsMarkType(mark.type) || text === '') return false
    const node = schema.text(text, mark.addToSet(state.storedMarks ?? $from.marks()))
    dispatch?.(alone(tr.replaceSelectionWith(node, false)))
    return true
  }
  if (!canLink(state)) return false
  dispatch?.(alone(tr.addMark(from, to, mark)))
  return true
}

/** Whether a link can go here. Code has none. */
export function canLink({ selection, schema, doc }: EditorState): boolean {
  const type = schema.marks.linkMark!
  if (selection.empty) return selection.$from.parent.inlineContent && selection.$from.parent.type.allowsMarkType(type)
  let can = false
  doc.nodesBetween(selection.from, selection.to, (node, _, parent) => {
    if (node.isText && parent!.type.allowsMarkType(type)) can = true
    return !can
  })
  return can
}

export const removeLink: Command = (state, dispatch) => {
  const link = linkAt(state)
  if (!link) return false
  dispatch?.(alone(state.tr.removeMark(link.from, link.to, state.schema.marks.linkMark)))
  return true
}

export interface Heading {
  level: number
  text: string
  /** The part after `#` in a link to it. */
  slug: string
}

/** The headings of the page with the names links use for them, as on the finished page. */
export function headingsOf(doc: Node): Heading[] {
  const next = createSlugger()
  const found: Heading[] = []
  doc.descendants((node) => {
    if (node.type.name === 'heading') {
      const text = node.children.map((child) => (child.isText ? child.text! : child.type.name === 'break' ? ' ' : '')).join('')
      found.push({ level: Number(settingsIn(node).level ?? 2), text, slug: next(text) })
    }
    return !node.inlineContent
  })
  return found
}
