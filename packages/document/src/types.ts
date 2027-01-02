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
  /** What the wiki says about an element it made itself. */
  own?: OwnElement
}

export type FieldKind = 'text' | 'number' | 'choice' | 'color' | 'length' | 'toggle' | 'image' | 'link'

/** Something that people fill in when they use an own element. Values are always stored as text. */
export interface Field {
  name: string
  label: string
  kind: FieldKind
  /** The value on pages that do not fill it in. */
  start: string
  help: string
  required: boolean
  /** For a choice. */
  options?: string[]
}

/** What a page needs to know about an element that the wiki made itself. */
export interface OwnElement {
  name: string
  label: string
  about: string
  fields: Field[]
  /** Whether it has a place for free content. */
  content: boolean
}

export interface ElementRegistry {
  get(type: string): ElementDeclaration | undefined
  /** The built-in elements. */
  all(): ElementDeclaration[]
  /** The elements that the wiki made itself. */
  own(): OwnElement[]
  /** Whether this is for writing an own element, where a field such as `[name]` can stand for any value. */
  readonly template: boolean
}

export function isText(node: PageNode): node is TextNode {
  return node.type === 'text'
}
