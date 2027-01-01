import { FONTS, type FontName } from './fonts.ts'

export type ThemeValue = string | number | boolean
export type ThemeValues = Record<string, ThemeValue>
export type ThemePart = 'colors' | 'text' | 'background' | 'header' | 'menu' | 'page' | 'elements'
export type ThemeOption = { value: string; label: string }

export type ThemeSetting = { label: string; part: ThemePart } & (
  /** A color with an empty default is the same as the one it follows, until someone chooses it. */
  | { kind: 'color'; default: string; follows?: string }
  | { kind: 'number'; default: number; min: number; max: number; unit: '' | 'px' | '%' }
  | { kind: 'choice'; default: string; options: ThemeOption[] }
  | { kind: 'toggle'; default: boolean }
  /** Without a font of its own, a part uses the font around it. */
  | { kind: 'font'; default: '' }
  /** The name of an image of the wiki. */
  | { kind: 'image'; default: '' }
)

const color = (part: ThemePart, label: string, value: string): ThemeSetting => ({ label, part, kind: 'color', default: value })
const following = (part: ThemePart, label: string, follows: string): ThemeSetting => ({ label, part, kind: 'color', default: '', follows })
const number = (part: ThemePart, label: string, value: number, min: number, max: number, unit: '' | 'px' | '%' = 'px'): ThemeSetting =>
  ({ label, part, kind: 'number', default: value, min, max, unit })
/** The first option is the default. */
const choice = (part: ThemePart, label: string, options: Record<string, string>): ThemeSetting =>
  ({ label, part, kind: 'choice', default: Object.keys(options)[0]!, options: Object.entries(options).map(([value, label]) => ({ value, label })) })
const toggle = (part: ThemePart, label: string, value: boolean): ThemeSetting => ({ label, part, kind: 'toggle', default: value })
const image = (part: ThemePart, label: string): ThemeSetting => ({ label, part, kind: 'image', default: '' })

/**
 * Everything that can be set in a theme. Wikis store only what differs from the default, so a default that was released
 * never changes. `css.ts` says what each setting does.
 */
export const themeSettings: Record<string, ThemeSetting> = {
  ink: color('colors', 'Text', '#1e2225'),
  softInk: color('colors', 'Soft text', '#575e64'),
  paper: color('colors', 'Page', '#ffffff'),
  line: color('colors', 'Lines', '#cfd4d8'),
  link: color('colors', 'Links', '#0b5394'),
  missing: color('colors', 'Links to missing pages', '#a3341f'),
  codePaper: color('colors', 'Behind code', '#eef0f2'),
  red: color('colors', 'Red', '#b3372e'),
  orange: color('colors', 'Orange', '#c2620f'),
  yellow: color('colors', 'Yellow', '#b98a00'),
  green: color('colors', 'Green', '#3c7d3a'),
  teal: color('colors', 'Teal', '#13767a'),
  blue: color('colors', 'Blue', '#2763a8'),
  purple: color('colors', 'Purple', '#7446a0'),
  pink: color('colors', 'Pink', '#b43d78'),
  gray: color('colors', 'Gray', '#6a737a'),

  bodyFont: { label: 'Font of text', part: 'text', kind: 'font', default: '' },
  bodySize: number('text', 'Size of text', 17, 14, 24),
  bodyLeading: number('text', 'Space between lines', 160, 120, 220, '%'),
  headingFont: { label: 'Font of headings', part: 'text', kind: 'font', default: '' },
  headingInk: following('text', 'Color of headings', 'ink'),
  headingScale: number('text', 'Size of headings', 100, 70, 180, '%'),
  headingWeight: number('text', 'Weight of headings', 650, 200, 900, ''),
  headingWidth: number('text', 'Width of headings', 100, 62, 125, '%'),
  headingCase: choice('text', 'Capitals in headings', { written: 'As written', upper: 'Only capitals', small: 'Small capitals' }),

  backdrop: color('background', 'Behind the page', '#ffffff'),
  backdropImage: image('background', 'Background image'),
  backdropRepeat: choice('background', 'Background image: how it fills the space', { tile: 'Repeated', cover: 'Fills the window and stays in place', once: 'Once at the top' }),

  headerPaper: following('header', 'Background of the header', 'backdrop'),
  headerInk: following('header', 'Text in the header', 'ink'),
  bannerImage: image('header', 'Banner'),
  bannerHeight: number('header', 'Least height of the header', 0, 0, 480),
  bannerPlace: choice('header', 'Part of the banner that stays visible', { center: 'Middle', top: 'Top', bottom: 'Bottom' }),
  headerSurface: toggle('header', 'Plain color behind the name when an image is there', true),
  logo: image('header', 'Logo'),
  logoPlace: choice('header', 'Place of the logo', { beside: 'Beside the name', above: 'Above the name', instead: 'Instead of the name' }),
  logoSize: number('header', 'Height of the logo', 64, 24, 240),
  headerSpace: number('header', 'Space above and below the name', 20, 0, 160),
  headerLine: toggle('header', 'Line below the header', true),
  nameFont: choice('header', 'Style of the name', { chosen: 'As in the settings of the wiki', heading: 'Like headings' }),
  nameSize: number('header', 'Size of the name', 34, 20, 120),
  namePlace: choice('header', 'Place of the name', { left: 'Left', center: 'Center' }),
  showDescription: toggle('header', 'Show the description', false),

  menuPlace: choice('menu', 'Place of the menu', { beside: 'Beside the name', top: 'On top', left: 'On the left', hidden: 'Hidden' }),
  menuPaper: following('menu', 'Background of the menu', 'backdrop'),
  menuInk: following('menu', 'Links in the menu', 'ink'),
  menuSurface: toggle('menu', 'Plain color behind the links when an image is there', true),
  menuSpace: number('menu', 'Space between links', 20, 8, 48),

  pageWidth: number('page', 'Width of the page', 1024, 560, 1800),
  pagePlace: choice('page', 'Place of the page', { left: 'Left', center: 'Center' }),
  pageSpace: number('page', 'Space inside the page', 0, 0, 96),
  pageGap: number('page', 'Space around the page', 40, 0, 120),
  corners: number('page', 'Round corners of the page', 0, 0, 40),
  pageBorder: number('page', 'Line around the page', 0, 0, 12),
  pageBorderInk: following('page', 'Color of the line around the page', 'line'),
  pageShadow: choice('page', 'Shadow of the page', { none: 'None', soft: 'Soft', hard: 'Hard edge' }),

  tint: number('elements', 'Strength of colored boxes', 9, 0, 25, '%'),
  elementCorners: number('elements', 'Round corners of boxes', 0, 0, 40),
  boxFill: choice('elements', 'Boxes: filling', { tinted: 'Colored', none: 'None' }),
  boxLine: choice('elements', 'Boxes: line', { none: 'No line', thin: 'Thin line', thick: 'Thick line', side: 'Thick line on the left' }),
  boxTitle: choice('elements', 'Boxes: title', { plain: 'Plain', bar: 'Colored bar', under: 'Underlined' }),
  infoFill: choice('elements', 'Info boxes: filling', { tinted: 'Colored', none: 'None' }),
  infoLine: choice('elements', 'Info boxes: line', { none: 'No line', thin: 'Thin line', thick: 'Thick line', top: 'Thick line on top' }),
  infoTitle: choice('elements', 'Info boxes: title', { plain: 'Plain', bar: 'Colored bar', center: 'Centered' }),
  tabStyle: choice('elements', 'Tabs', { line: 'Line under the open tab', boxes: 'Boxes', filled: 'Filled' }),
  quoteStyle: choice('elements', 'Quotes', { plain: 'Set in', side: 'Line on the left', large: 'Large' }),
  tableStyle: choice('elements', 'Tables', { rows: 'Lines between rows', grid: 'Grid', stripes: 'Stripes' }),
  tableHead: choice('elements', 'Tables: first row', { plain: 'Plain', tinted: 'Colored' }),
  imageLine: choice('elements', 'Images: line', { none: 'No line', thin: 'Thin line', thick: 'Thick line' }),
  dividerStyle: choice('elements', 'Dividers', { thin: 'Thin line', thick: 'Thick line', dotted: 'Dots', short: 'Short line' }),
}

const isColor = (value: unknown): value is string => typeof value === 'string' && value.length === 7 && /^#[0-9a-f]{6}$/i.test(value)
/** Names with a slash or only dots would lead to another address. */
export const isFileName = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 150 && value.trim() === value && value.isWellFormed()
  && !/[/\\\p{Cc}]/u.test(value) && !/^\.+$/.test(value)

function check(setting: ThemeSetting, value: unknown): string | null {
  const { label } = setting
  switch (setting.kind) {
    case 'color':
      return isColor(value) || (value === '' && setting.follows) ? null : `${label} must be a code such as #1a7f8e.`
    case 'number':
      return Number.isInteger(value) && Number(value) >= setting.min && Number(value) <= setting.max ? null : `${label} must be a whole number from ${setting.min} to ${setting.max}.`
    case 'choice':
      return setting.options.some((option) => option.value === value) ? null : `${label} must be one of: ${setting.options.map((option) => option.value).join(', ')}.`
    case 'toggle':
      return typeof value === 'boolean' ? null : `${label} must be true or false.`
    case 'font':
      return value === '' || (typeof value === 'string' && Object.hasOwn(FONTS, value)) ? null : `${label} must be one of: ${Object.keys(FONTS).join(', ')}.`
    case 'image':
      return value === '' || isFileName(value) ? null : `${label} must be the name of an image.`
  }
}

/** Checks the values of a theme, and keeps those that differ from the defaults. */
export function checkTheme(values: unknown): { ok: true; values: ThemeValues } | { ok: false; problems: { setting: string; message: string }[] } {
  if (typeof values !== 'object' || values === null || Array.isArray(values)) return { ok: false, problems: [{ setting: '', message: 'A theme must be a list of settings.' }] }
  const problems: { setting: string; message: string }[] = []
  const kept: ThemeValues = {}
  for (const [name, value] of Object.entries(values)) {
    const setting = Object.hasOwn(themeSettings, name) ? themeSettings[name]! : null
    const message = setting ? check(setting, value) : `There is no setting "${name.slice(0, 40)}".`
    if (message) {
      problems.push({ setting: name, message })
      continue
    }
    const canonical = setting!.kind === 'color' ? String(value).toLowerCase() : value
    if (canonical !== setting!.default) kept[name] = canonical
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, values: kept }
}

/** The value of every setting, where colors that follow others have the color of those. */
export function allValues(values: ThemeValues): ThemeValues {
  const all: ThemeValues = {}
  for (const [name, setting] of Object.entries(themeSettings)) all[name] = values[name] ?? setting.default
  for (const [name, setting] of Object.entries(themeSettings)) {
    if (setting.kind === 'color' && setting.follows && all[name] === '') all[name] = all[setting.follows]!
  }
  return all
}

/** The fonts that have to be loaded for a theme. */
export function fontsOf({ bodyFont, headingFont }: ThemeValues): FontName[] {
  return [...new Set([bodyFont, headingFont])].filter((name) => name && 'source' in FONTS[name as FontName]) as FontName[]
}

/** The logo is part of the page, because it has its own proportions and the name has to take its place if it is missing. */
export interface Logo {
  image: string
  place: 'beside' | 'above' | 'instead'
}
export function logoOf(values: ThemeValues): Logo | null {
  const { logo, logoPlace } = allValues(values)
  return logo ? { image: String(logo), place: logoPlace as Logo['place'] } : null
}
