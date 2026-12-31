/** Collects values that cannot be expressed with fixed classes, and gives each its own generated class. */
export class StyleSheet {
  private readonly classes = new Map<string, string>()

  add(declaration: string): string {
    const known = this.classes.get(declaration)
    if (known) return known
    const name = `ws-v${this.classes.size + 1}`
    this.classes.set(declaration, name)
    return name
  }

  toString(): string {
    return Array.from(this.classes, ([declaration, name]) => `.${name}{${declaration}}\n`).join('')
  }
}
