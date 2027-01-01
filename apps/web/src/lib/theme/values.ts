import { changedSettings, checkTheme, FONTS, type FontName, type ThemePart, themeSettings, type ThemeValue, type ThemeValues } from '@wikistead/theme'

export const PART_NAMES: Record<ThemePart, string> = { colors: 'Colors', text: 'Text', background: 'Background', header: 'Header', menu: 'Menu', page: 'Page', elements: 'Elements' }
export const settingsOf = (part: ThemePart): string[] => Object.keys(themeSettings).filter((name) => themeSettings[name]!.part === part)

/** The setting that a color is the same as, unless it gets its own. */
export const followed = (name: string): string | undefined => {
  const setting = themeSettings[name]!
  return setting.kind === 'color' ? setting.follows : undefined
}

type Field = (name: string) => string

/** A color has two fields, one to pick it and one for its code. Without scripts only one of them changes. */
function readColor(name: string, field: Field): string {
  const [code, picked, was] = [`set:${name}`, `pick:${name}`, `was:${name}`].map((key) => field(key).trim().toLowerCase())
  const full = /^[0-9a-f]{6}$/.test(code!) ? `#${code}` : code!
  if (full !== was) return full
  if (picked && picked !== was) return picked
  return field(`same:${name}`) === 'on' ? '' : full
}

function readValue(name: string, field: Field): unknown {
  const text = field(`set:${name}`)
  switch (themeSettings[name]!.kind) {
    case 'color': return readColor(name, field)
    case 'number': return text.trim() === '' ? null : Number(text)
    case 'toggle': return text === 'on'
    default: return text.trim()
  }
}

/** Reads a theme from a form, with a message for each setting whose value is not allowed. */
export function readTheme(field: Field): { values: ThemeValues; wrong: Record<string, string> } {
  const given = Object.fromEntries(Object.keys(themeSettings).map((name) => [name, readValue(name, field)]))
  const result = checkTheme(given)
  if (result.ok) return { values: result.values, wrong: {} }
  const wrong = Object.fromEntries(result.problems.map(({ setting, message }) => [setting, message]))
  const rest = checkTheme(Object.fromEntries(Object.entries(given).filter(([name]) => !(name in wrong))))
  return { values: rest.ok ? rest.values : {}, wrong }
}

export const valueOf = (values: ThemeValues, name: string): ThemeValue => values[name] ?? themeSettings[name]!.default

/** What a setting goes back to: first to what readers see, and from there to the default. Null if it is at both. */
export function backTo(name: string, value: ThemeValue, published: ThemeValues): ThemeValue | null {
  const usual = themeSettings[name]!.default
  return [valueOf(published, name), usual].find((other) => other !== value) ?? null
}

/** Puts one value into a theme, which only holds what differs from the defaults. */
export function withValue(values: ThemeValues, name: string, value: ThemeValue): ThemeValues {
  const { [name]: _, ...rest } = values
  return value === themeSettings[name]!.default ? rest : { ...rest, [name]: value }
}

export function inWords(name: string, value: ThemeValue): string {
  const setting = themeSettings[name]!
  switch (setting.kind) {
    case 'color': return value === '' ? `same as ${themeSettings[setting.follows!]!.label}` : String(value)
    case 'number': return `${value}${setting.unit === '%' ? '%' : ''}`
    case 'choice': return setting.options.find((option) => option.value === value)?.label ?? String(value)
    case 'toggle': return value ? 'on' : 'off'
    case 'font': return value === '' ? 'same as around it' : FONTS[value as FontName].label
    case 'image': return value === '' ? 'none' : String(value)
  }
}

/** The names of the images in a theme. */
export const imagesOf = (values: ThemeValues): string[] =>
  Object.keys(themeSettings).flatMap((name) => (themeSettings[name]!.kind === 'image' && values[name] ? [String(values[name])] : []))

/** Where a theme is used, in lines. */
export const placesOf = (usedBy: { wiki: boolean; categories: string[]; pages: number }): string[] => [
  ...(usedBy.wiki ? ['The whole wiki'] : []), ...usedBy.categories.map((name) => `Category ${name}`),
  ...(usedBy.pages > 0 ? [usedBy.pages === 1 ? '1 page with a theme of its own' : `${usedBy.pages} pages with a theme of their own`] : []),
]

/** What a setting is called, or the CSS of a theme. */
export const labelOf = (name: string): string => (name === 'css' ? 'CSS' : themeSettings[name]!.label)

/** What changes from one theme to another, such as “Size of text: 17, now 19”. */
export const changesOf = (before: ThemeValues, after: ThemeValues): { name: string; label: string; was: string; now: string }[] =>
  changedSettings(before, after).map((name) => ({ name, label: themeSettings[name]!.label, was: inWords(name, valueOf(before, name)), now: inWords(name, valueOf(after, name)) }))
