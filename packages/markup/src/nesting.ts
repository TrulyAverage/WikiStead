/** Far beyond what a valid page can contain. Real limits are checked on the finished page. */
const MAXIMUM_NESTING = 40

const LIST_OR_QUOTE_MARKERS = /^(?:[ \t]*(?:>|[-+*](?=[ \t])|\d{1,9}[.)](?=[ \t])))*/

/**
 * Finds the first line that nests absurdly deep, so that hostile text is refused before the parser spends time on
 * it. Returns the line's index, or -1. This only estimates structure: it never refuses a page that could be valid,
 * but the parser still has to defend itself.
 */
export function findDeepNesting(lines: string[]): number {
  let code: { marker: string; length: number; quotes: number } | null = null
  /** Column where the content of each open list item starts. */
  let lists: number[] = []
  let fences: number[] = []

  for (const [index, line] of lines.entries()) {
    const closing = /^[ \t>]*(:{3,})[ \t]*$/.exec(line)
    if (closing) {
      // The outermost element with a short enough fence closes, along with everything inside it.
      const closed = fences.findIndex((length) => length <= closing[1]!.length)
      if (closed >= 0) fences = fences.slice(0, closed)
    }

    if (code) {
      const end = new RegExp(`^(?:[ \\t]*>){0,${code.quotes}}[ \\t]*${code.marker}{${code.length},}[ \\t]*$`)
      if (end.test(line)) code = null
      continue
    }

    const markers = /^\s*([-*])(?:\s*\1)*\s*$/.test(line) ? '' : LIST_OR_QUOTE_MARKERS.exec(line)![0]
    const quotes = markers.split('>').length - 1
    const content = line.slice(markers.length)

    const items = [...markers.matchAll(/[-+*]|\d+[.)]/g)]
    if (items.length > 0) {
      lists = lists.filter((column) => column <= items[0]!.index)
      for (const item of items) lists.push(item.index + item[0].length + 1)
    }

    const opening = /^[ \t]*(:{3,})[A-Za-z]/.exec(content)
    if (opening) fences.push(opening[1]!.length)

    const fence = /^[ \t]*(?:(`{3,})[^`]*|(~{3,}).*)$/.exec(content)
    if (fence) {
      const characters = (fence[1] ?? fence[2])!
      code = { marker: characters[0]!, length: characters.length, quotes }
    }

    if (Math.max(lists.length, quotes, fences.length) > MAXIMUM_NESTING) return index
  }
  return -1
}
