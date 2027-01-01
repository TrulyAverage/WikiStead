import type { ElementNode } from '@wikistead/document'
import { diff3MergeRegions } from 'node-diff3'
import { type Content, fingerprint, type Merge, type MergePart } from './versions.ts'

/** Combines two changed versions of a page. Both have to be in canonical form, like `base`. */
export function mergeContents(base: Content, mine: Content, theirs: Content): Merge {
  const parts = mergeElements(base.document.children, mine.document.children, theirs.document.children)
  const title = mergeValue(base.title, mine.title, theirs.title)
  const theme = mergeValue(base.theme, mine.theme, theirs.theme)
  const tags = mergeTags(base.tags, mine.tags, theirs.tags)
  if (isUndecided(title) || isUndecided(theme) || parts.some((part) => part.kind === 'conflict')) return { ok: false, parts, title, tags, theme }
  return { ok: true, content: { title, tags, theme, document: { version: 1, children: parts.flatMap((part) => part.kind === 'settled' ? part.elements : []) } } }
}

/** Whether two people chose different values. */
export const isUndecided = (value: unknown): value is { mine: unknown; theirs: unknown } => value !== null && typeof value === 'object'

export function mergeValue<Value extends string | null>(base: Value, mine: Value, theirs: Value): Value | { mine: Value; theirs: Value } {
  if (mine === theirs || theirs === base) return mine
  return mine === base ? theirs : { mine, theirs }
}

export function mergeTags(base: string[], mine: string[], theirs: string[]): string[] {
  const kept = base.filter((tag) => mine.includes(tag) && theirs.includes(tag))
  const added = [...mine, ...theirs].filter((tag) => !base.includes(tag))
  return [...new Set([...kept, ...added])].sort()
}

function mergeElements(base: ElementNode[], mine: ElementNode[], theirs: ElementNode[]): MergePart[] {
  const elements = { a: mine, o: base, b: theirs }
  const keys = { a: mine.map(fingerprint), o: base.map(fingerprint), b: theirs.map(fingerprint) }
  const parts: MergePart[] = []
  const settle = (...settled: ElementNode[]) => {
    if (settled.length === 0) return
    const last = parts.at(-1)
    if (last?.kind === 'settled') last.elements.push(...settled)
    else parts.push({ kind: 'settled', elements: settled })
  }
  const choose = (mine: ElementNode[], theirs: ElementNode[]) => {
    const last = parts.at(-1)
    if (last?.kind === 'conflict') {
      last.mine.push(...mine)
      last.theirs.push(...theirs)
    } else parts.push({ kind: 'conflict', mine: [...mine], theirs: [...theirs] })
  }

  for (const region of diff3MergeRegions(keys.a, keys.o, keys.b)) {
    if (region.stable) {
      settle(...elements[region.buffer].slice(region.bufferStart, region.bufferStart + region.bufferLength))
      continue
    }
    const a = mine.slice(region.aStart, region.aStart + region.aLength)
    const b = theirs.slice(region.bStart, region.bStart + region.bLength)
    const same = (first: string[], second: string[]) => first.length === second.length && first.every((key, index) => key === second[index])
    if (same(region.aContent, region.bContent) || same(region.bContent, region.oContent)) settle(...a)
    else if (same(region.aContent, region.oContent)) settle(...b)
    else if (a.length === b.length && a.length === region.oLength) {
      // The library reports changes to neighbors as one conflict. Element by element most of them are none.
      for (const [index, key] of region.oContent.entries()) {
        const [ours, other] = [region.aContent[index], region.bContent[index]]
        if (ours === other || other === key) settle(a[index]!)
        else if (ours === key) settle(b[index]!)
        else choose([a[index]!], [b[index]!])
      }
    } else choose(a, b)
  }
  return parts
}
