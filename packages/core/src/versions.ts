import type { ElementNode, PageDocument } from '@wikistead/document'

/** Everything about a page that people write themselves. */
export interface Content {
  title: string
  tags: string[]
  document: PageDocument
}

export type Merge =
  | { ok: true; content: Content }
  | { ok: false; parts: MergePart[]; title: string | { mine: string; theirs: string }; tags: string[] }

export type MergePart =
  | { kind: 'settled'; elements: ElementNode[] }
  | { kind: 'conflict'; mine: ElementNode[]; theirs: ElementNode[] }

export interface Comparison {
  title: { before: string; after: string } | null
  tags: { added: string[]; removed: string[] }
  rows: ComparisonRow[]
}

export type ComparisonRow =
  | { kind: 'same'; count: number }
  | { kind: 'added' | 'removed'; label: string; settings: { label: string; value: string }[]; text: string }
  | { kind: 'changed'; label: string; settings: SettingChange[]; words: Words[]; formatting: boolean }

export interface SettingChange {
  label: string
  before: string
  after: string
}

export interface Words {
  kind: 'same' | 'added' | 'removed'
  text: string
}

/** The same text for the same value. The database does not keep the order of keys, so plain JSON would not do. */
export const fingerprint = (value: unknown): string => JSON.stringify(value, (_, part) =>
  part && typeof part === 'object' && !Array.isArray(part)
    ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
    : part)
