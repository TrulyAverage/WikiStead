import { type Completion, type CompletionContext, type CompletionResult, snippetCompletion } from '@codemirror/autocomplete'
import { type ElementRegistry, PALETTE, typeOfOwn } from '@wikistead/document'
import { MARKDOWN_ELEMENTS, nameOfType, typeOfName } from '@wikistead/markup'

interface Part {
  name: string
  label: string
  help: string
  toggle: boolean
  values: readonly string[]
}

/** Completes the names of elements, of their settings and fields, and values that can be chosen. */
export function completeElements(registry: ElementRegistry): (context: CompletionContext) => CompletionResult | null {
  const names: Completion[] = [
    ...registry.own().map(({ name, label, about }) => ({ label: nameOfType(typeOfOwn(name), registry), detail: label, ...(about && { info: about }), type: 'class', boost: 1 })),
    ...registry.all().filter(({ type, placement }) => placement !== 'inline' && !MARKDOWN_ELEMENTS.has(type)).map(({ type, label }) => ({ label: type, detail: label, type: 'class' })),
  ]

  const partsOf = (name: string): Part[] => {
    const element = registry.get(typeOfName(name, registry))
    if (!element) return []
    const valuesOf = (kind: string, options: readonly string[] = []) => (kind === 'color' ? PALETTE : kind === 'toggle' ? ['true', 'false'] : options)
    if (element.own) return element.own.fields.map(({ name, label, help, kind, options }) => ({ name, label, help, toggle: kind === 'toggle', values: valuesOf(kind, options) }))
    return Object.entries(element.settings).map(([name, setting]) => ({ name, label: setting.label, help: '', toggle: setting.kind === 'toggle', values: valuesOf(setting.kind, 'options' in setting ? setting.options : []) }))
  }

  return (context) => {
    const line = context.state.doc.lineAt(context.pos)
    const before = line.text.slice(0, context.pos - line.from)
    const name = /^[\s>]*:{2,}([a-z0-9-]*)$/.exec(before)
    if (name) {
      const open = (text: string) => /^[a-z0-9-]*$/.test(text) && (context.explicit || (text !== '' && !names.some(({ label }) => label === text)))
      // Enter has to start a new line after the end of an element and after a whole name.
      return open(name[1]!) ? { from: context.pos - name[1]!.length, options: names, validFor: open } : null
    }

    const inside = /^[\s>]*:{2,}([a-z0-9-]+)\{((?:[^"}]|"[^"]*")*)("[^"]*)?$/.exec(before)
    if (!inside) return null
    const [, element, given, value] = inside
    const parts = partsOf(element!)
    if (value !== undefined) {
      const part = parts.find(({ name }) => name === /([a-z0-9-]+)=$/i.exec(given!)?.[1])
      if (!part || part.values.length === 0) return null
      return { from: context.pos - value.length + 1, options: part.values.map((label) => ({ label, type: 'constant' })), validFor: /^[^"]*$/ }
    }
    const typed = /(?:^|\s)([a-z0-9-]*)$/i.exec(given!)
    if (!typed) return null
    const used = new Set(Array.from(given!.matchAll(/(?:^|\s)([a-z0-9-]+)(?==|\s)/gi), (match) => match[1]))
    return {
      from: context.pos - typed[1]!.length, validFor: /^[a-z0-9-]*$/i,
      options: parts.filter(({ name }) => !used.has(name)).map(({ name, label, help, toggle }) => {
        const completion = { label: name, detail: label, ...(help && { info: help }), type: 'property' }
        return toggle ? completion : snippetCompletion(`${name}="\${}"`, completion)
      }),
    }
  }
}
