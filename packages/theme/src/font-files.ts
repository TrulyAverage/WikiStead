import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FONTS, type Font, type FontName } from './fonts.ts'

/** The `@font-face` rules of each font, and where the files they name are. */
const rules = new Map<string, string>()
const files = new Map<string, string>()

for (const [name, { label, source }] of Object.entries(FONTS) as [string, Font][]) {
  const css = (source?.sheets ?? []).map((sheet) => {
    const path = fileURLToPath(import.meta.resolve(`@fontsource-variable/${source!.name}/${sheet}`))
    return readFileSync(path, 'utf8')
      .replace(/\/\*.*?\*\/\s*/gs, '')
      .replace(/font-family: [^;]*;/g, `font-family: 'WS ${label}';`)
      .replace(/url\(\.\/files\/([^)]*)\)/g, (_, file: string) => {
        files.set(file, join(dirname(path), 'files', file))
        return `url(/-/fonts/${file})`
      })
  })
  rules.set(name, css.join('\n'))
}

/** Browsers load only the files for the letters that are on a page. */
export const fontFaces = (name: FontName): string => rules.get(name)!
export const fontFile = (name: string): string | null => files.get(name) ?? null
