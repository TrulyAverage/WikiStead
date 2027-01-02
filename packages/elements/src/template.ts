import { checkSetting, type ElementNode, type Field, type FieldKind, fieldAlone, fieldsIn, isText, type OwnElement, ownName, type PageDocument, type PageNode, type SettingDeclaration } from '@wikistead/document'
import { type ElementPosition, parseMarkup, serializeMarkup } from '@wikistead/markup'
import { KIND_NAMES } from './fields.ts'
import { templateRegistry } from './registries.ts'

export interface TemplateProblem {
  line: number
  column: number
  message: string
}

export type TemplateResult =
  | { ok: true; document: PageDocument; content: boolean; hints: TemplateProblem[] }
  | { ok: false; problems: TemplateProblem[] }

const anyElements = templateRegistry('any')

/** Whether this is the place where people write freely. */
export const isContent = (node: PageNode): boolean => {
  const only = !isText(node) && node.type === 'paragraph' && node.children?.length === 1 ? node.children[0]! : null
  return only !== null && isText(only) && !only.marks?.length && only.text.trim() === '[content]'
}

/** Reads the code of an own element. `own` are the elements that it can use. */
export function parseTemplate(source: string, fields: Field[], own: { elements: OwnElement[]; kept: string[] } | 'any'): TemplateResult {
  const result = parseMarkup(source, templateRegistry(own))
  if (!result.ok) return result
  const { problems, hints, content } = checkTemplate(result.document, fields)
  const placed = (found: Found[]) => found.map(({ path, message }) => ({ line: lineOf(result.positions, path), column: 1, message }))
  return problems.length > 0 ? { ok: false, problems: placed(problems) } : { ok: true, document: result.document, content, hints: placed(hints) }
}

/** Writes an own element as code. */
export const serializeTemplate = (document: PageDocument): string => serializeMarkup(document, anyElements)

function lineOf(positions: ElementPosition[], path: number[]): number {
  for (let length = path.length; length > 0; length--) {
    const found = positions.find((position) => position.path.length === length && position.path.every((index, depth) => index === path[depth]))
    if (found) return found.startLine
  }
  return 1
}

interface Found {
  path: number[]
  message: string
}

/** Checks that the fields in the code of an own element exist and fit where they are used. */
export function checkTemplate(document: PageDocument, fields: Field[]): { problems: Found[]; hints: Found[]; content: boolean } {
  const byName = new Map(fields.map((field) => [field.name, field]))
  const problems: Found[] = []
  const hints: Found[] = []
  let content = false

  const unknown = (name: string) => `There is no field called "${name}"`
  const inText = (text: string, path: number[]) => {
    for (const name of new Set(fieldsIn(text))) {
      if (name === 'content') hints.push({ path, message: '[content] only works as a paragraph of its own.' })
      else if (!byName.has(name)) hints.push({ path, message: `${unknown(name)}, so [${name}] stays as it is.` })
    }
  }
  /** `where` needs a field of one of these kinds. */
  const expect = (name: string, kinds: FieldKind[], where: string, path: number[]) => {
    const field = byName.get(name)
    if (!field) problems.push({ path, message: `${unknown(name)}.` })
    else if (!kinds.includes(field.kind)) problems.push({ path, message: `${where} needs a field for ${KIND_NAMES[kinds[0]!]}. "${name}" is one for ${KIND_NAMES[field.kind]}.` })
  }

  function inSetting(node: ElementNode, name: string, declaration: SettingDeclaration, value: unknown, path: number[]): void {
    if (typeof value !== 'string') return
    if (declaration.kind === 'text') return inText(value, path)
    const field = fieldAlone(value)
    if (field !== null) return expect(field, KINDS[declaration.kind], `The ${declaration.label.toLowerCase()} of a ${anyElements.get(node.type)!.label.toLowerCase()}`, path)
    const inside = fieldsIn(value).find((name) => byName.has(name))
    if (inside) hints.push({ path, message: `[${inside}] is not filled in here. The ${name === 'file' ? 'image' : declaration.label.toLowerCase()} must be [${inside}] and nothing else.` })
  }

  function visit(nodes: PageNode[], around: number[]): void {
    nodes.forEach((node, index) => {
      const path = [...around, index]
      if (isText(node)) {
        inText(node.text, path)
        for (const mark of node.marks ?? []) {
          if (mark.type !== 'link') continue
          const field = fieldAlone(mark.href)
          if (field === null) inText(mark.href, path)
          else expect(field, ['link', 'text'], 'A link', path)
        }
        return
      }
      if (node.type === 'code') return
      if (isContent(node)) {
        if (content) problems.push({ path, message: 'There can only be one place for content.' })
        content = true
        return
      }
      if (node.type === 'show') {
        const { when, is } = node.settings as { when: string; is?: string }
        const field = byName.get(when)
        if (!field) problems.push({ path, message: `${unknown(when)}.` })
        else if (is !== undefined && field.options && checkSetting({ kind: 'choice', label: '', default: '', options: field.options }, is)) problems.push({ path, message: `"${when}" is never "${is}". It can be: ${field.options.join(', ')}.` })
      } else if (ownName(node.type) !== null) {
        for (const value of Object.values(node.settings ?? {})) inText(String(value), path)
      } else {
        for (const [name, declaration] of Object.entries(anyElements.get(node.type)?.settings ?? {})) inSetting(node, name, declaration, node.settings?.[name], path)
      }
      visit(node.children ?? [], path)
    })
  }
  visit(document.children, [])
  return { problems, hints, content }
}

/** The kinds of fields that can stand for the value of a setting. */
const KINDS: Record<SettingDeclaration['kind'], FieldKind[]> = {
  text: ['text'], number: ['number'], choice: ['choice', 'text'], color: ['color'], length: ['length'], toggle: ['toggle'], image: ['image'],
}
