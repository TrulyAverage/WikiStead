import type { ElementDeclaration, ElementRegistry } from './types.ts'

export function createRegistry(declarations: ElementDeclaration[]): ElementRegistry {
  const byType = new Map<string, ElementDeclaration>()
  for (const declaration of declarations) {
    if (byType.has(declaration.type)) {
      throw new Error(`Element "${declaration.type}" is declared twice.`)
    }
    byType.set(declaration.type, declaration)
  }
  return {
    get: (type) => byType.get(type),
    all: () => [...byType.values()],
  }
}
