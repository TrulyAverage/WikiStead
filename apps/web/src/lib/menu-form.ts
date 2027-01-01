import type { MenuEntry } from '@wikistead/core'

/** A line of the form that changes a menu. `inside` is a link in the group above it. */
export interface Line { kind: 'link' | 'inside' | 'group'; label: string; to: string }

export const linesOf = (entries: MenuEntry[]): Line[] => entries.flatMap((entry): Line[] => ('links' in entry
  ? [{ kind: 'group', label: entry.label, to: '' }, ...entry.links.map((link) => ({ kind: 'inside' as const, ...link }))]
  : [{ kind: 'link', ...entry }]))

export function entriesOf(lines: Line[]): MenuEntry[] {
  const entries: MenuEntry[] = []
  for (const { kind, label, to } of lines) {
    const last = entries.at(-1)
    if (kind === 'group') entries.push({ label, links: [] })
    else if (kind === 'inside' && last && 'links' in last) last.links.push({ label, to })
    else entries.push({ label, to })
  }
  return entries
}

/** Reads the lines of the form. */
export function readLines(field: (name: string) => string): Line[] {
  const count = Math.min(Number(field('lines')) || 0, 500)
  return Array.from({ length: count }, (_, index) => {
    const kind = field(`kind-${index}`)
    return { kind: kind === 'group' || kind === 'inside' ? kind : 'link', label: field(`label-${index}`), to: field(`to-${index}`) }
  })
}

/** The group a link would go into: the one right above it. */
export function groupAbove(lines: Line[], index: number): Line | null {
  if (lines[index]?.kind !== 'link') return null
  const above = lines.slice(0, index).findLast(({ kind }) => kind !== 'inside')
  return above?.kind === 'group' ? above : null
}

/** Lines that stand together: a group with its links, or one link. Within a group, each link is its own block. */
function blocks(lines: Line[], index: number): { start: number; end: number }[] {
  const within = lines[index]!.kind === 'inside'
  const starts = lines.flatMap(({ kind }, at) => ((kind === 'inside') === within ? [at] : []))
  if (!within) return starts.map((start, at) => ({ start, end: starts[at + 1] ?? lines.length }))
  const first = lines.slice(0, index).findLastIndex(({ kind }) => kind !== 'inside')
  const after = lines.findIndex(({ kind }, at) => at > index && kind !== 'inside')
  return starts.filter((start) => start > first && (after < 0 || start < after)).map((start) => ({ start, end: start + 1 }))
}

/** Whether a line can move in a direction. */
export function canMove(lines: Line[], index: number, by: 1 | -1): boolean {
  const all = blocks(lines, index)
  return all[all.findIndex(({ start }) => start === index) + by] !== undefined
}

/** Does what a button of the form says, such as `up-3`. `focus` is the line to continue at. */
export function changeLines<L extends Line>(lines: L[], command: string, make: (line: Line) => L = (line) => line as L): { lines: L[]; focus: number } {
  const [what, number] = command.split('-')
  const index = Number(number)
  const line = lines[index]
  if (what === 'link' || what === 'group') return { lines: [...lines, make({ kind: what, label: '', to: '' })], focus: lines.length }
  if (!line) return { lines, focus: -1 }

  const end = lines.findIndex(({ kind }, at) => at > index && kind !== 'inside')
  const next = line.kind === 'link' ? index + 1 : end < 0 ? lines.length : end
  if (what === 'add' && line.kind === 'group') return { lines: lines.toSpliced(next, 0, make({ kind: 'inside', label: '', to: '' })), focus: next }
  if (what === 'remove') {
    const rest = lines.toSpliced(index, line.kind === 'group' ? next - index : 1)
    return { lines: rest, focus: Math.min(index, rest.length - 1) }
  }
  if (what === 'in' && groupAbove(lines, index)) return { lines: lines.with(index, { ...line, kind: 'inside' }), focus: index }
  if (what === 'out' && line.kind === 'inside') return { lines: lines.toSpliced(next, 0, { ...line, kind: 'link' }).toSpliced(index, 1), focus: next - 1 }
  if ((what === 'up' || what === 'down') && canMove(lines, index, what === 'up' ? -1 : 1)) {
    const all = blocks(lines, index)
    const at = all.findIndex(({ start }) => start === index)
    const [first, second] = what === 'up' ? [all[at - 1]!, all[at]!] : [all[at]!, all[at + 1]!]
    const changed = [...lines.slice(0, first.start), ...lines.slice(second.start, second.end), ...lines.slice(first.start, first.end), ...lines.slice(second.end)]
    return { lines: changed, focus: what === 'up' ? first.start : first.start + second.end - second.start }
  }
  return { lines, focus: -1 }
}
