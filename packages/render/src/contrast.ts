import type { Settings } from '@wikistead/document'

const PAPER = '#ffffff'
/** What WCAG asks of lines and other shapes that carry meaning. */
const VISIBLE = 3

/** The contrast of two colors such as `#1a7f8e`, from 1 to 21. */
export function contrast(first: string, second: string): number {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b)
  return (high! + 0.05) / (low! + 0.05)
}

function luminance(color: string): number {
  const [red, green, blue] = [1, 3, 5].map((start) => {
    const part = Number.parseInt(color.slice(start, start + 2), 16) / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!
}

/**
 * Says if a color someone chose cannot be seen well. Text on a tinted element stays readable with every color, because
 * only a little of it is mixed into the paper. A pale line disappears.
 */
export function colorWarning(type: string, { color, border }: Settings): string | null {
  const line = type === 'tabs' || (border !== undefined && border !== 'none')
  if (!line || typeof color !== 'string' || !color.startsWith('#') || contrast(color, PAPER) >= VISIBLE) return null
  return 'This color is hard to see as a line on the page. Choose a darker one.'
}
