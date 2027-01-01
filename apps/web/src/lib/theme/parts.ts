import type { ThemePart } from '@wikistead/theme'

interface Part {
  part: ThemePart
  selector: string
  /** The setting that someone who clicks there most likely looks for. */
  setting: string
}

/** What can be found on a page, from large to small. Of those at one place, the last one counts. */
export const PARTS: Part[] = [
  { part: 'header', selector: '.ws-header', setting: 'bannerImage' },
  { part: 'header', selector: '.ws-name', setting: 'nameSize' },
  { part: 'menu', selector: '.ws-menu', setting: 'menuPlace' },
  { part: 'page', selector: '.ws-sheet', setting: 'pageWidth' },
  { part: 'text', selector: '.ws-page :is(p, li)', setting: 'bodyFont' },
  { part: 'text', selector: '.ws-sheet :is(h1, h2, h3, h4, h5, h6)', setting: 'headingFont' },
  { part: 'elements', selector: '.ws-page blockquote', setting: 'quoteStyle' },
  { part: 'elements', selector: '.ws-table', setting: 'tableStyle' },
  { part: 'elements', selector: '.ws-tabs', setting: 'tabStyle' },
  { part: 'elements', selector: '.ws-collapsible', setting: 'tint' },
  { part: 'elements', selector: '.ws-box', setting: 'boxFill' },
  { part: 'elements', selector: '.ws-infobox', setting: 'infoFill' },
  { part: 'elements', selector: '.ws-image', setting: 'imageLine' },
  { part: 'elements', selector: '.ws-page hr', setting: 'dividerStyle' },
  { part: 'colors', selector: '.ws-code, .ws-page code', setting: 'codePaper' },
  { part: 'colors', selector: '.ws-page a', setting: 'link' },
]
const BACKGROUND: Part = { part: 'background', selector: '', setting: 'backdrop' }

interface Rect { left: number; top: number; right: number; bottom: number }
/** Lines are too thin to be hit exactly. */
const REACH = 4
const contains = ({ left, top, right, bottom }: Rect, x: number, y: number) => {
  const reach = bottom - top < 2 * REACH ? REACH : 0
  return right > left && x >= left && x <= right && y >= top - reach && y <= bottom + reach
}

/** Finds the part of a page at a place on the screen. By size and place alone, because nothing on the page can be clicked. */
export function partAt(area: Element, x: number, y: number): (Part & { rect: Rect }) | null {
  const whole = area.getBoundingClientRect()
  if (!contains(whole, x, y)) return null
  let found: Part & { rect: Rect } = { ...BACKGROUND, rect: whole }
  for (const part of PARTS) {
    for (const element of area.querySelectorAll(part.selector)) {
      let rect: Rect = element.getBoundingClientRect()
      // A banner is as wide as the page, also where the menu stands beside the name.
      if (part.selector === '.ws-header') rect = { left: whole.left, right: whole.right, top: rect.top, bottom: rect.bottom }
      if (contains(rect, x, y)) found = { ...part, rect }
    }
  }
  return found
}
