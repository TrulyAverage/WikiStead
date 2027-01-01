import { type ThemeValue, type ThemeValues, themeSettings } from './settings.ts'

/** What a theme consists of: the values of its controls, and the CSS that someone wrote for it. */
export interface ThemeContent {
  values: ThemeValues
  css: string
}

/** A setting that two people changed to different values, or `css`. */
export interface ThemeConflict {
  setting: string
  mine: ThemeValue
  theirs: ThemeValue
}

/** Both people's changes. Where they contradict each other, mine. */
export interface ThemeMerge extends ThemeContent {
  /** What the other person changed. */
  changed: string[]
  conflicts: ThemeConflict[]
}

const valueOf = (values: ThemeValues, setting: string): ThemeValue => values[setting] ?? themeSettings[setting]!.default

/** The settings in which two themes differ. */
export const changedSettings = (before: ThemeValues, after: ThemeValues): string[] =>
  Object.keys(themeSettings).filter((setting) => valueOf(before, setting) !== valueOf(after, setting))

/** The settings in which two themes differ, and `css` if that does. */
export const changedParts = (before: ThemeContent, after: ThemeContent): string[] =>
  [...changedSettings(before.values, after.values), ...(before.css === after.css ? [] : ['css'])]

/** Joins what two people changed in the same version of a theme. CSS counts as a whole, because its order decides what wins. */
export function mergeThemes(base: ThemeContent, mine: ThemeContent, theirs: ThemeContent): ThemeMerge {
  const values: ThemeValues = {}
  const changed = changedParts(base, theirs)
  const conflicts: ThemeConflict[] = []
  /** Of three values, the one that counts. */
  function choose<Value extends ThemeValue>(setting: string, before: Value, own: Value, other: Value): Value {
    if (!changed.includes(setting) || own === other) return own
    if (own === before) return other
    conflicts.push({ setting, mine: own, theirs: other })
    return own
  }
  for (const [setting, { default: usual }] of Object.entries(themeSettings)) {
    const value = choose(setting, valueOf(base.values, setting), valueOf(mine.values, setting), valueOf(theirs.values, setting))
    if (value !== usual) values[setting] = value
  }
  return { values, css: choose('css', base.css, mine.css, theirs.css), changed, conflicts }
}
