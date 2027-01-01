import type { ImageState } from '@wikistead/core'
import { fixColor, hardToRead, onImage, type ThemePart, themeSettings, type ThemeValues } from '@wikistead/theme'
import { followed, withValue } from './values.ts'

export interface Warning {
  /** The setting that has to change. */
  setting: string
  label: string
  /** Null for the CSS. */
  part: ThemePart | null
  words: string
  /** What a button sets it to: a color, or `true` for the plain color behind a part. Null if nothing can be offered. */
  fix: string | true | null
}

const TEXTS: Record<string, string> = {
  ink: 'Text is', softInk: 'Soft text is', link: 'Links are', missing: 'Links to missing pages are', headingInk: 'Headings are', headerInk: 'The name of the wiki is', menuInk: 'The menu is',
}
const PLACES: Record<string, string> = { paper: 'on the page', codePaper: 'on code', headerPaper: 'on the header', menuPaper: 'on its background' }
const COLORS = 9
const IMAGES: Record<Exclude<ImageState, 'ok'>, string> = { limited: 'Some readers of this wiki cannot see this image.', missing: 'There is no image with this name any more.' }
export const NO_COLOR = 'No single color can be read everywhere it is used. Change one of the backgrounds.'

const list = (words: string[]) => new Intl.ListFormat('en-GB').format(words)

function placesOf(behind: string[]): string {
  const boxes = behind.filter((name) => !(name in PLACES))
  const places = behind.filter((name) => name in PLACES).map((name) => PLACES[name]!)
  if (boxes.length === COLORS) places.push('on boxes of every color')
  else if (boxes.length > 0) places.push(`on ${list(boxes)} boxes`)
  return list(places)
}

/** What not everyone can read or see with a theme. `images` has the images that were looked up, and `cssImages` names those in its CSS. */
export function warningsOf(values: ThemeValues, images: Record<string, ImageState>, cssImages: string[] = []): Warning[] {
  const found: Warning[] = []
  const add = (setting: string, words: string, fix: Warning['fix'] = null) => found.push({ setting, label: themeSettings[setting]!.label, part: themeSettings[setting]!.part, words, fix })
  const unknown = onImage(values)
  const pairs = hardToRead(values).filter(({ text, behindColor }, _, all) => {
    // Nobody sees the plain color while there is an image in its place.
    if (unknown.some((part) => text === `${part}Ink`)) return false
    const follows = followed(text)
    return !follows || values[text] !== undefined || !all.some((other) => other.text === follows && other.behindColor === behindColor)
  })
  for (const [text, places] of Map.groupBy(pairs, (pair) => pair.text)) {
    const fix = fixColor(values, text)
    const what = TEXTS[text] ? `${TEXTS[text]} hard to read ${placesOf([...new Set(places.map(({ behind }) => behind))])}.` : `Lines in ${text} are hard to see on the page.`
    add(text, fix ? what : `${what} ${NO_COLOR}`, fix)
  }
  for (const part of unknown) add(`${part}Surface`, `Nobody can tell whether the ${part === 'header' ? 'name' : 'menu'} can be read on this image.`, true)
  for (const [name, { kind }] of Object.entries(themeSettings)) {
    const image = kind === 'image' ? String(values[name] ?? '') : ''
    const state = Object.hasOwn(images, image) ? images[image]! : 'ok'
    if (state !== 'ok') add(name, IMAGES[state])
  }
  for (const name of cssImages) {
    const state = Object.hasOwn(images, name) ? images[name]! : 'ok'
    if (state !== 'ok') found.push({ setting: 'css', label: 'CSS', part: null, words: IMAGES[state].replace('this image', `“${name}”`).replace('this name', `the name “${name}”`), fix: null })
  }
  return found
}

/** Does what the button of a warning offers. */
export function fixWarning(values: ThemeValues, setting: string): ThemeValues {
  if (setting === 'headerSurface' || setting === 'menuSurface') return withValue(values, setting, true)
  const color = themeSettings[setting]?.kind === 'color' ? fixColor(values, setting) : null
  return color ? withValue(values, setting, color) : values
}
