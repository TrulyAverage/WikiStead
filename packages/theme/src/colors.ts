import { allValues, type ThemeValues } from './settings.ts'

/** What WCAG asks of text, and of lines and other shapes that carry meaning. */
const READABLE = 4.5
export const VISIBLE = 3

/** The contrast of two colors such as `#1a7f8e`, from 1 to 21. */
export function contrast(first: string, second: string): number {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b)
  return (high! + 0.05) / (low! + 0.05)
}

const parts = (color: string) => [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16))

function luminance(color: string): number {
  const [red, green, blue] = parts(color).map((value) => {
    const part = value / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!
}

/** The same as `color-mix(in srgb, first percent%, second)` in CSS. */
export function mix(first: string, second: string, percent: number): string {
  const others = parts(second)
  return `#${parts(first).map((part, index) => Math.round((part * percent + others[index]! * (100 - percent)) / 100).toString(16).padStart(2, '0')).join('')}`
}

/** Two colors of a theme that are too close to each other. */
export interface Pair {
  /** The setting with the color of the text or line. */
  text: string
  /** The setting with the color behind it. For boxes and bars it is the color they are tinted with. */
  behind: string
  behindColor: string
  ratio: number
  needed: number
  /** The color that is closest to the text's and can be read. */
  closest: string
}

/** How much color the titles of boxes have if they are bars. */
export const BAR = 25
const PALETTE = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray']

/** Finds everything in a theme that is hard to read. */
export function hardToRead(values: ThemeValues): Pair[] {
  const all = allValues(values) as Record<string, string>
  const bars = all.boxTitle === 'bar' || all.infoTitle === 'bar' || all.tabStyle === 'filled'
  const pairs: [text: string, behind: string, color: string, needed: number][] = []
  const add = (text: string, behind: string, needed = READABLE, color = all[behind]!) => pairs.push([text, behind, color, needed])

  for (const text of ['ink', 'softInk', 'link', 'missing', 'headingInk']) add(text, 'paper')
  for (const text of ['ink', 'link', 'missing']) add(text, 'codePaper')
  add('headerInk', 'headerPaper')
  add('menuInk', 'menuPaper')
  for (const name of PALETTE) {
    add(name, 'paper', VISIBLE)
    const tinted = mix(all[name]!, all.paper!, Number(all.tint))
    for (const text of ['ink', 'softInk', 'link', 'missing', 'headingInk']) add(text, name, READABLE, tinted)
    if (bars) add('ink', name, READABLE, mix(all[name]!, all.paper!, BAR))
  }
  return pairs.flatMap(([text, behind, behindColor, needed]) => {
    const ratio = contrast(all[text]!, behindColor)
    return ratio >= needed ? [] : [{ text, behind, behindColor, ratio, needed, closest: closest(all[text]!, behindColor, needed) }]
  })
}

/** Parts whose text stands directly on an image, because the plain color behind it is turned off. Nobody can tell whether it can be read. */
export function onImage(values: ThemeValues): ('header' | 'menu')[] {
  const all = allValues(values)
  const name = all.showDescription || !(all.logo && all.logoPlace === 'instead')
  const header = !all.headerSurface && name && (all.bannerImage || all.backdropImage)
  const menu = !all.menuSurface && all.menuPlace !== 'hidden' && (all.backdropImage || (all.bannerImage && all.menuPlace === 'beside'))
  return [...(header ? ['header' as const] : []), ...(menu ? ['menu' as const] : [])]
}

function closest(color: string, behind: string, needed: number): string {
  for (let percent = 1; percent < 100; percent++) {
    for (const end of ['#000000', '#ffffff']) {
      const moved = mix(end, color, percent)
      if (contrast(moved, behind) >= needed) return moved
    }
  }
  return contrast('#000000', behind) > contrast('#ffffff', behind) ? '#000000' : '#ffffff'
}
