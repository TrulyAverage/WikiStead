import { checkHref } from './links.ts'
import { checkSetting, hasForbiddenCharacters } from './settings.ts'
import { checkValues, fieldAlone, ownName, shownType } from './own.ts'
import type { ElementDeclaration, ElementRegistry, PageDocument } from './types.ts'

export interface DocumentProblem {
  /** Child indexes from the root of the page. */
  path: number[]
  message: string
}

export type ValidationResult =
  | { ok: true; document: PageDocument }
  | { ok: false; problems: DocumentProblem[] }

export const LIMITS = {
  depth: 20,
  nodes: 50_000,
  /** Characters across all text, link addresses and settings of a page. */
  textLength: 500_000,
  markupLength: 1_000_000,
}

export const TOO_LARGE = 'This page is too large.'

const SIMPLE_MARKS = ['bold', 'italic', 'strike', 'code']

type Fields = Record<string, unknown>

export function validateDocument(input: unknown, registry: ElementRegistry): ValidationResult {
  if (!isRecord(input) || !Array.isArray(input.children) || !hasOnlyKeys(input, ['version', 'children'])) {
    return { ok: false, problems: [{ path: [], message: 'This is not a page.' }] }
  }
  if (input.version !== 1) {
    return { ok: false, problems: [{ path: [], message: 'This page uses an unknown format version.' }] }
  }
  const sizeProblem = checkSize(input.children)
  if (sizeProblem) return { ok: false, problems: [{ path: [], message: sizeProblem }] }

  const checker = new Checker(registry)
  input.children.forEach((child, index) => checker.checkBlock(child, [index]))
  if (checker.problems.length > 0) return { ok: false, problems: checker.problems }
  return { ok: true, document: input as unknown as PageDocument }
}

/** Measures the page with its own stack, so hostile nesting cannot exhaust the call stack. */
function checkSize(children: unknown[]): string | null {
  const stack: { nodes: unknown[]; depth: number }[] = [{ nodes: children, depth: 1 }]
  let count = 0
  let characters = 0
  while (stack.length > 0) {
    const { nodes, depth } = stack.pop()!
    count += nodes.length
    if (count > LIMITS.nodes) return TOO_LARGE
    for (const node of nodes) {
      if (!isRecord(node)) continue
      if (node.type === 'table') count += missingCells(node.children)
      if (count > LIMITS.nodes) return TOO_LARGE
      if (typeof node.text === 'string') characters += node.text.length
      if (Array.isArray(node.marks)) {
        for (const mark of node.marks) if (isRecord(mark) && typeof mark.href === 'string') characters += mark.href.length
      }
      if (isRecord(node.settings)) {
        for (const value of Object.values(node.settings)) if (typeof value === 'string') characters += value.length
      }
      if (characters > LIMITS.textLength) return TOO_LARGE
      if (node.type !== 'text' && depth > LIMITS.depth) return 'This page has elements nested too deeply.'
      if (Array.isArray(node.children)) stack.push({ nodes: node.children, depth: depth + 1 })
    }
  }
  return null
}

/** Cells that have to be added to give every row of a table the same width. */
function missingCells(rows: unknown): number {
  if (!Array.isArray(rows)) return 0
  const widths = rows.map((row) => (isRecord(row) && Array.isArray(row.children) ? row.children.length : 0))
  const widest = widths.reduce((most, width) => Math.max(most, width), 0)
  return widths.reduce((missing, width) => missing + widest - width, 0)
}

interface InlineContext {
  allowsBreaks: boolean
  /** Inline elements around the current position. None may contain itself. */
  within: string[]
}

type ReadNode =
  | { node: Fields; declaration: ElementDeclaration; children: unknown[] }
  | { node: Fields; declaration: null; children: [] }

class Checker {
  readonly problems: DocumentProblem[] = []
  private readonly registry: ElementRegistry

  constructor(registry: ElementRegistry) {
    this.registry = registry
  }

  checkBlock(node: unknown, path: number[]): void {
    const element = this.readElement(node, path)
    if (!element) return
    if (!element.declaration) return this.report(path, 'Text must be inside a paragraph or another text element.')
    const { declaration } = element
    if (declaration.placement === 'inline') {
      return this.report(path, `${declaration.label} can only be used inside text.`)
    }
    if (declaration.placement === 'child') {
      return this.report(path, `${declaration.label} can only be used inside ${this.parentsOf(declaration)}.`)
    }
    this.checkContent(declaration, element.children, path)
  }

  private checkContent(declaration: ElementDeclaration, children: unknown[], path: number[]): void {
    const { content } = declaration
    if (content === 'none') {
      if (children.length > 0) this.report(path, `${declaration.label} cannot contain anything.`)
    } else if (content === 'blocks') {
      children.forEach((child, index) => this.checkBlock(child, [...path, index]))
    } else if (content === 'plain') {
      children.forEach((child, index) => this.checkPlain(declaration, child, [...path, index]))
    } else if (content === 'inline') {
      const context = { allowsBreaks: declaration.allowsBreaks ?? true, within: [] }
      children.forEach((child, index) => this.checkInline(child, [...path, index], context))
    } else {
      this.checkNamedChildren(declaration, content, children, path)
    }
  }

  private checkNamedChildren(
    parent: ElementDeclaration, content: { only: string[]; min: number }, children: unknown[], path: number[],
  ): void {
    const names = content.only.map((type) => this.registry.get(type)?.label ?? type).join(' or ')
    if (children.length < content.min) {
      this.report(path, `${parent.label} needs at least ${content.min === 1 ? 'one' : content.min} ${names}.`)
    }
    children.forEach((child, index) => {
      const childPath = [...path, index]
      const element = this.readElement(child, childPath)
      if (!element) return
      if (!element.declaration || !content.only.includes(element.declaration.type)) {
        return this.report(childPath, `${parent.label} can only contain ${names}.`)
      }
      this.checkContent(element.declaration, element.children, childPath)
    })
  }

  private checkPlain(parent: ElementDeclaration, node: unknown, path: number[]): void {
    if (!isRecord(node) || node.type !== 'text' || node.marks !== undefined) {
      return this.report(path, `${parent.label} can only contain unformatted text.`)
    }
    this.checkText(node, path)
  }

  private checkInline(node: unknown, path: number[], context: InlineContext): void {
    const element = this.readElement(node, path)
    if (!element) return
    if (!element.declaration) return this.checkText(element.node, path)
    const { declaration, children } = element
    if (declaration.placement !== 'inline') {
      return this.report(path, `${declaration.label} cannot be used inside text.`)
    }
    if (declaration.type === 'break' && !context.allowsBreaks) {
      return this.report(path, 'A line break cannot be used here.')
    }
    if (context.within.includes(declaration.type)) {
      return this.report(path, `${declaration.label} cannot be used inside itself.`)
    }
    if (declaration.content !== 'inline') return this.checkContent(declaration, children, path)
    const inner = {
      allowsBreaks: context.allowsBreaks && (declaration.allowsBreaks ?? true),
      within: [...context.within, declaration.type],
    }
    children.forEach((child, index) => this.checkInline(child, [...path, index], inner))
  }

  private checkText(node: Fields, path: number[]): void {
    if (typeof node.text !== 'string' || !hasOnlyKeys(node, ['type', 'text', 'marks'])) {
      return this.report(path, 'This text is not stored correctly.')
    }
    if (hasForbiddenCharacters(node.text.replace(/[\n\t]/g, ''))) {
      this.report(path, 'This text contains an invisible character that cannot be saved.')
    }
    if (node.marks === undefined) return
    if (!Array.isArray(node.marks)) return this.report(path, 'This text has unknown formatting.')
    const seen = new Set<unknown>()
    for (const mark of node.marks) {
      const problem = checkMark(mark, this.registry.template)
      if (problem) return this.report(path, problem)
      const { type } = mark as Fields
      if (seen.has(type)) return this.report(path, `This text has ${String(type)} formatting twice.`)
      seen.add(type)
    }
  }

  /** Checks everything about a node except its children. Text nodes come back without a declaration. */
  private readElement(node: unknown, path: number[]): ReadNode | null {
    if (!isRecord(node) || typeof node.type !== 'string') {
      this.report(path, 'This is not an element.')
      return null
    }
    if (node.type === 'text') return { node, declaration: null, children: [] }
    const declaration = this.registry.get(node.type)
    if (!declaration) {
      this.report(path, `There is no element called "${shownType(node.type)}".`)
      return null
    }
    if (
      !hasOnlyKeys(node, ['type', 'settings', 'children']) ||
      (node.settings !== undefined && !isRecord(node.settings)) ||
      (node.children !== undefined && !Array.isArray(node.children))
    ) {
      this.report(path, `${declaration.label} is not stored correctly.`)
      return null
    }
    this.checkSettings(declaration, node.settings ?? {}, path)
    return { node, declaration, children: node.children ?? [] }
  }

  private checkSettings(declaration: ElementDeclaration, settings: Fields, path: number[]): void {
    if (ownName(declaration.type) !== null) {
      const problem = checkValues(declaration.label, settings)
      if (problem) this.report(path, problem)
      return
    }
    for (const [name, value] of Object.entries(settings)) {
      if (!Object.hasOwn(declaration.settings, name)) {
        this.report(path, `${declaration.label} has no setting called "${name}".`)
        continue
      }
      if (this.registry.template && fieldAlone(value) !== null) continue
      const problem = checkSetting(declaration.settings[name]!, value)
      if (problem) this.report(path, problem)
    }
    for (const [name, setting] of Object.entries(declaration.settings)) {
      if ('required' in setting && setting.required && !Object.hasOwn(settings, name)) {
        this.report(path, `${setting.label} is required.`)
      }
    }
  }

  private parentsOf(declaration: ElementDeclaration): string {
    const parents = this.registry.all().filter(
      ({ content }) => typeof content === 'object' && content.only.includes(declaration.type))
    return parents.map((parent) => parent.label).join(' or ')
  }

  private report(path: number[], message: string): void {
    this.problems.push({ path, message })
  }
}

function checkMark(mark: unknown, template: boolean): string | null {
  if (isRecord(mark)) {
    if (mark.type === 'link') {
      if (typeof mark.href !== 'string' || !hasOnlyKeys(mark, ['type', 'href'])) return 'This link has no address.'
      return template && fieldAlone(mark.href) !== null ? null : checkHref(mark.href)
    }
    if (SIMPLE_MARKS.includes(mark.type as string) && hasOnlyKeys(mark, ['type'])) return null
  }
  return 'This text has unknown formatting.'
}

function isRecord(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOnlyKeys(value: Fields, allowed: string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key))
}
