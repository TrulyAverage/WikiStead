const REPLACEMENTS: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => REPLACEMENTS[character]!)
}

/** `true` writes the bare attribute. `undefined` and `false` leave it out. */
export type Attributes = Record<string, string | number | boolean | undefined>

export function openTag(name: string, attributes: Attributes = {}): string {
  let result = `<${name}`
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue
    result += value === true ? ` ${key}` : ` ${key}="${escapeHtml(String(value))}"`
  }
  return `${result}>`
}

/** Wraps content that is already HTML. */
export function tag(name: string, attributes: Attributes, content: string): string {
  return `${openTag(name, attributes)}${content}</${name}>`
}
