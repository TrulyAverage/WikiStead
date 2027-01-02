import { labelOf, ownName, typeOfOwn } from './own.ts'
import type { ElementDeclaration, ElementRegistry, OwnElement } from './types.ts'

/**
 * `own` has the elements that the wiki made itself. `kept` are names of elements that are gone but still on the page,
 * which has to stay possible. `former` are elements under names that they had before. `any` accepts every name.
 * For `template`, see `ElementRegistry`.
 */
export function createRegistry(declarations: ElementDeclaration[], own: { elements: OwnElement[]; kept: string[]; former?: OwnElement[] } | 'any' = { elements: [], kept: [] }, { template = false } = {}): ElementRegistry {
  const byType = new Map<string, ElementDeclaration>()
  for (const declaration of declarations) {
    if (byType.has(declaration.type)) {
      throw new Error(`Element "${declaration.type}" is declared twice.`)
    }
    byType.set(declaration.type, declaration)
  }
  const builtIn = [...byType.values()]
  const elements = own === 'any' ? [] : own.elements
  for (const name of own === 'any' ? [] : own.kept) byType.set(typeOfOwn(name), unknown(name))
  for (const element of own === 'any' ? [] : [...own.former ?? [], ...elements]) byType.set(typeOfOwn(element.name), { ...unknown(element.name), label: element.label, own: element })
  return {
    get(type) {
      const found = byType.get(type)
      if (found || own !== 'any') return found
      const name = ownName(type)
      return name === null ? undefined : unknown(name)
    },
    all: () => builtIn,
    own: () => elements,
    template,
  }
}

const unknown = (name: string): ElementDeclaration => ({ type: typeOfOwn(name), label: labelOf(name), group: 'data', placement: 'block', content: 'blocks', settings: {} })
