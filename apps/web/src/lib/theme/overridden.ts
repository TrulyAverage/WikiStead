import { type ControlUse, type CssRule, settingsSet } from '@wikistead/theme'

const SIDES: [RegExp, string][] = [[/block-start/, 'top'], [/block-end/, 'bottom'], [/inline-start/, 'left'], [/inline-end/, 'right']]
const known = new Map<string, string[]>()

/** The parts of a property, as this browser splits it. */
function partsOf(property: string): string[] {
  let parts = known.get(property)
  if (!parts) {
    const { style } = document.createElement('i')
    style.setProperty(property, 'initial')
    parts = [...style].map((part) => SIDES.reduce((name, [side, other]) => name.replace(side, other), part))
    known.set(property, parts)
  }
  return parts
}

/** The settings whose custom property is set, with the first line that does. */
export function setDirectly(sets: { property: string; line: number }[]): Map<string, number> {
  const found = new Map<string, number>()
  for (const { property, line } of sets) for (const setting of settingsSet(property)) if (!found.has(setting)) found.set(setting, line)
  return found
}

/**
 * Settings that CSS changes, with the line of the first rule that does. It sets their custom property, or the same
 * property of something in `area` that the setting changes too.
 */
export function overriddenBy(rules: CssRule[], uses: ControlUse[], area: Element): Map<string, number> {
  const places = new Map<Element, Map<string, Set<string>>>()
  for (const { setting, selector, property } of uses) {
    const elements = [...area.querySelectorAll(selector), ...(area.matches(selector) ? [area] : [])]
    for (const element of elements) {
      const properties = places.get(element) ?? places.set(element, new Map()).get(element)!
      for (const part of partsOf(property)) properties.set(part, (properties.get(part) ?? new Set()).add(setting))
    }
  }
  const found = new Map<string, number>()
  const add = (setting: string, line: number) => { if (line < (found.get(setting) ?? Infinity)) found.set(setting, line) }
  for (const { matches, media, declarations } of rules) {
    if (matches === '' || !media.every((condition) => matchMedia(condition).matches)) continue
    for (const { property, line } of declarations) for (const setting of settingsSet(property)) add(setting, line)
    const parts = declarations.flatMap(({ property, line }) => (property.startsWith('--') ? [] : partsOf(property).map((part) => ({ part, line }))))
    if (parts.length === 0) continue
    let elements: Element[]
    try {
      elements = [...document.querySelectorAll(matches)]
    } catch {
      // This browser does not understand the selector, so it leaves out the rule as well.
      continue
    }
    for (const element of elements) {
      const properties = places.get(element)
      if (properties) for (const { part, line } of parts) for (const setting of properties.get(part) ?? []) add(setting, line)
    }
  }
  return found
}
