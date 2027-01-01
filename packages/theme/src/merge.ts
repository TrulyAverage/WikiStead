import { type ThemeValue, type ThemeValues, themeSettings } from './settings.ts'

/** A setting that two people changed to different values. */
export interface ThemeConflict {
  setting: string
  mine: ThemeValue
  theirs: ThemeValue
}

export interface ThemeMerge {
  /** Both people's changes. Where they contradict each other, mine. */
  values: ThemeValues
  /** What the other person changed. */
  changed: string[]
  conflicts: ThemeConflict[]
}

const valueOf = (values: ThemeValues, setting: string): ThemeValue => values[setting] ?? themeSettings[setting]!.default

/** The settings in which two themes differ. */
export const changedSettings = (before: ThemeValues, after: ThemeValues): string[] =>
  Object.keys(themeSettings).filter((setting) => valueOf(before, setting) !== valueOf(after, setting))

/** Joins what two people changed in the same version of a theme. */
export function mergeThemes(base: ThemeValues, mine: ThemeValues, theirs: ThemeValues): ThemeMerge {
  const values: ThemeValues = {}
  const changed = changedSettings(base, theirs)
  const conflicts: ThemeConflict[] = []
  for (const [setting, { default: usual }] of Object.entries(themeSettings)) {
    const [own, other] = [valueOf(mine, setting), valueOf(theirs, setting)]
    const isTheirs = changed.includes(setting)
    if (isTheirs && own !== other && own !== valueOf(base, setting)) conflicts.push({ setting, mine: own, theirs: other })
    const value = isTheirs && own === valueOf(base, setting) ? other : own
    if (value !== usual) values[setting] = value
  }
  return { values, changed, conflicts }
}
