import { type ElementNode, type ElementRegistry, PALETTE, type Settings } from '@wikistead/document'

/** Fixed classes, and values that no fixed class can express. Later entries win. */
export type Look = (string | { property: string; value: string })[]

/** Elements whose class only depends on their type. */
const STYLED = ['image', 'gallery', 'columns', 'box', 'infobox', 'tabs', 'collapsible']

/** All settings of an element, with defaults filled in. */
export function settingsOf(node: ElementNode, registry: ElementRegistry): Settings {
  const declared = Object.entries(registry.get(node.type)?.settings ?? {})
  return { ...Object.fromEntries(declared.map(([name, { default: value }]) => [name, value])), ...node.settings }
}

/**
 * How an element looks on the page. The settings must already be validated. An image without a width takes the width
 * of its picture, so that a long caption cannot widen it.
 */
export function elementLook(node: ElementNode, registry: ElementRegistry, naturalWidth?: number): Look {
  if (node.type === 'column') {
    const width = node.settings?.width
    return width ? ['ws-column', 'ws-fixed', { property: 'width', value: String(width) }] : ['ws-column']
  }
  if (!STYLED.includes(node.type)) return []
  const { color, border, spacing, width, align, phone } = settingsOf(node, registry) as Record<string, string>
  const look: Look = [`ws-${node.type}`, 'ws-styled']
  if (color) look.push('ws-tinted', PALETTE.includes(color) ? `ws-color-${color}` : { property: '--ws-accent', value: color.toLowerCase() })
  if (border && border !== 'none') look.push(`ws-border-${border}`)
  look.push(`ws-spacing-${spacing}`, `ws-align-${align}`, `ws-phone-${phone}`)
  if (width) look.push({ property: 'width', value: width })
  else if (node.type === 'image' && naturalWidth !== undefined) look.push('ws-natural', { property: 'width', value: `${naturalWidth}px` })
  return look
}
