import type { Settings } from '@wikistead/document'
import { contrast, VISIBLE } from '@wikistead/theme'

/**
 * Says if a color someone chose cannot be seen well on a page of the color `paper`. Text on a tinted element stays
 * readable with every color, because only a little of it is mixed into the paper. A line too close to it disappears.
 */
export function colorWarning(type: string, { color, border }: Settings, paper = '#ffffff'): string | null {
  const line = type === 'tabs' || (border !== undefined && border !== 'none')
  if (!line || typeof color !== 'string' || !color.startsWith('#') || contrast(color, paper) >= VISIBLE) return null
  return `This color is hard to see as a line on the page. Choose a ${contrast('#000000', paper) > contrast('#ffffff', paper) ? 'darker' : 'lighter'} one.`
}
