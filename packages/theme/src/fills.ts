import { OPTIONS, PROPERTIES } from './css.ts'
import { FONTS } from './fonts.ts'
import { allValues, themeSettings } from './settings.ts'

const filled = new Map<string, string[]>([['--ws-logo-size', ['logoSize']], ['--ws-logo-place', ['logoPlace']]])
const fills = (property: string, setting: string) => {
  const settings = filled.get(property) ?? []
  if (!settings.includes(setting)) filled.set(property, [...settings, setting])
}
const usual = allValues({})
const sample = (setting: string) => (themeSettings[setting]!.kind === 'font' ? Object.keys(FONTS)[0] : usual[setting])
for (const [setting, write] of Object.entries(PROPERTIES)) for (const property of Object.keys(write(sample(setting) as never))) fills(property, setting)
for (const [setting, options] of Object.entries(OPTIONS)) {
  for (const { '': area = '' } of Object.values(options)) for (const [property] of area.matchAll(/--[\w-]+(?=:)/g)) fills(property, setting)
}

/** The settings that fill a custom property. */
export const settingsSet = (property: string): string[] => filled.get(property) ?? []
