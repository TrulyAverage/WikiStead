import { PALETTE, type Settings } from '@wikistead/document'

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

/** Classes for the settings that layout and media elements share. Values must already be validated. */
export function styleClasses(settings: Settings, sheet: StyleSheet): string[] {
  const { color, border, spacing, width, align, phone } = settings as Record<string, string>
  const classes = ['ws-styled']
  if (color) classes.push('ws-tinted', PALETTE.includes(color) ? `ws-color-${color}` : sheet.add(`--ws-accent:${color.toLowerCase()}`))
  if (border && border !== 'none') classes.push(`ws-border-${border}`)
  classes.push(`ws-spacing-${spacing}`, `ws-align-${align}`, `ws-phone-${phone}`)
  if (width) classes.push(sheet.add(`width:${width}`))
  return classes
}
