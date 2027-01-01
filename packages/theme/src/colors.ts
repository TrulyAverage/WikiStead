import { allValues, type ThemeValues } from './settings.ts'

/** What WCAG asks of text, and of lines and other shapes that carry meaning. */
const READABLE = 4.5
export const VISIBLE = 3

/** The contrast of two colors such as `#1a7f8e`, from 1 to 21. */
export function contrast(first: string, second: string): number {
  const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b)
  return (high! + 0.05) / (low! + 0.05)
}

const parts = (color: string): [number, number, number] => {
  const number = Number.parseInt(color.slice(1), 16)
  return [number >> 16, (number >> 8) & 255, number & 255]
}

/** How much light each of the 256 steps of a color gives. */
const LIGHT = Array.from({ length: 256 }, (_, value) => {
  const part = value / 255
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
})

function luminance(color: string): number {
  const [red, green, blue] = parts(color)
  return 0.2126 * LIGHT[red]! + 0.7152 * LIGHT[green]! + 0.0722 * LIGHT[blue]!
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

interface Meeting {
  text: string
  behind: string
  behindColor: string
  needed: number
}

/** Every color of text or a line with each color it can stand on. */
function meetings(all: Record<string, string>): Meeting[] {
  const bars = all.boxTitle === 'bar' || all.infoTitle === 'bar' || all.tabStyle === 'filled'
  const found: Meeting[] = []
  const add = (text: string, behind: string, needed = READABLE, behindColor = all[behind]!) => found.push({ text, behind, behindColor, needed })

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
  return found
}

const fails = (all: Record<string, string>, { text, behindColor, needed }: Meeting) => contrast(all[text]!, behindColor) < needed

/** Finds everything in a theme that is hard to read. */
export function hardToRead(values: ThemeValues): Pair[] {
  const all = allValues(values) as Record<string, string>
  return meetings(all).filter((meeting) => fails(all, meeting)).map(({ text, behind, behindColor, needed }) => (
    { text, behind, behindColor, ratio: contrast(all[text]!, behindColor), needed, closest: closest(all[text]!, behindColor, needed) }))
}

/** From a color to black and to white, in steps too small to jump over a narrow range. */
const STEPS = 400

/**
 * The closest color for a setting with which it can be read everywhere, and which makes nothing else hard to read. Null
 * if there is none.
 */
export function fixColor(values: ThemeValues, setting: string): string | null {
  const all = allValues(values) as Record<string, string>
  const before = meetings(all)
  const own = before.filter(({ text }) => text === setting)
  const broken = new Set(before.filter((meeting) => fails(all, meeting)).map(({ text, behind }) => `${text} ${behind}`))
  const solves = (color: string) => {
    if (own.some(({ behindColor, needed }) => contrast(color, behindColor) < needed)) return false
    const after = allValues({ ...values, [setting]: color }) as Record<string, string>
    return meetings(after).every((meeting) => !fails(after, meeting) || (meeting.text !== setting && broken.has(`${meeting.text} ${meeting.behind}`)))
  }
  for (let step = 0; step <= STEPS; step++) {
    for (const end of ['#000000', '#ffffff']) {
      const color = mix(end, all[setting]!, (step * 100) / STEPS)
      if (solves(color)) return color
    }
  }
  // A strong color can tint its box too much in every shade. Then a gray can still do.
  for (let value = 0; value < 256; value++) {
    const gray = `#${value.toString(16).padStart(2, '0').repeat(3)}`
    if (solves(gray)) return gray
  }
  return null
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
  const ends = ['#000000', '#ffffff'].filter((end) => contrast(end, behind) >= needed)
  for (let percent = 1; percent < 100; percent++) {
    for (const end of ends) {
      const moved = mix(end, color, percent)
      if (contrast(moved, behind) >= needed) return moved
    }
  }
  return contrast('#000000', behind) > contrast('#ffffff', behind) ? '#000000' : '#ffffff'
}
