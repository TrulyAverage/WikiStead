import type { ElementPosition } from '@wikistead/markup'

/** The innermost element on a line, or else the last one before it. */
export function pathOf(positions: ElementPosition[], line: number): number[] | null {
  const on = positions.findLast(({ startLine, endLine }) => startLine <= line && line <= endLine)
  return (on ?? positions.findLast(({ startLine }) => startLine <= line))?.path ?? null
}

/** The first line of an element, or of the closest one around it that has a line. */
export function lineOf(positions: ElementPosition[], path: number[]): number | null {
  const lines = new Map(positions.map(({ path, startLine }) => [path.join(), startLine]))
  for (let length = path.length; length > 0; length--) {
    const line = lines.get(path.slice(0, length).join())
    if (line) return line
  }
  return null
}
