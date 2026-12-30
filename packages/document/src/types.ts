export type SettingValue = string | number | boolean
export type Settings = Record<string, SettingValue>

export type Mark = { type: 'bold' | 'italic' | 'strike' | 'code' } | { type: 'link'; href: string }

export interface TextNode {
  type: 'text'
  text: string
  marks?: Mark[]
}

export interface ElementNode {
  type: string
  settings?: Settings
  children?: PageNode[]
}

export type PageNode = TextNode | ElementNode

export interface PageDocument {
  version: 1
  children: ElementNode[]
}

export type SettingDeclaration = { label: string } & (
  | { kind: 'text'; default: string; maxLength: number; required?: boolean }
  | { kind: 'number'; default: number; min: number; max: number }
  | { kind: 'choice'; default: string; options: string[] }
  | { kind: 'color'; default: '' }
  | { kind: 'length'; default: '' }
  | { kind: 'toggle'; default: boolean }
  | { kind: 'image'; default: ''; required?: boolean }
)

export interface ElementDeclaration {
  type: string
  label: string
  group: 'text' | 'media' | 'layout' | 'data' | 'generated'
  /** `child` elements appear only inside a parent whose content names them. */
  placement: 'block' | 'inline' | 'child'
  content: 'blocks' | 'inline' | 'plain' | 'none' | { only: string[]; min: number }
  /** Whether inline content may contain line breaks. Defaults to true. */
  allowsBreaks?: boolean
  settings: Record<string, SettingDeclaration>
}

export interface ElementRegistry {
  get(type: string): ElementDeclaration | undefined
  all(): ElementDeclaration[]
}

export function isText(node: PageNode): node is TextNode {
  return node.type === 'text'
}
