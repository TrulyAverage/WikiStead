import { themeAddress } from './theme-address.ts'

/** Style sheets of themes by version. They never change, so each is fetched once. */
const sheets = new Map<string, CSSStyleSheet>()
let wanted: string | null = null
let shown: CSSStyleSheet | null = null

/** Style sheets that the theme has to win over. */
const below = new Set<CSSStyleSheet>()

/** Adds CSS that the theme wins over, until the function that this returns is called. */
export function addBelow(css: string): () => void {
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(css)
  below.add(sheet)
  document.adoptedStyleSheets = [sheet, ...document.adoptedStyleSheets]
  document.getElementById('element-css')?.remove()
  return () => {
    below.delete(sheet)
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet)
  }
}

/** The theme chosen in an editor, while one is open. It counts instead of the one the screen came with. */
export const editing: { css: string | null | undefined } = $state({ css: undefined })

/** Fetches the CSS of a theme, so that it is there before the page that needs it. Does nothing on the server. */
export async function prepareTheme(css: string | null | undefined, load: typeof fetch = fetch): Promise<void> {
  if (!css || sheets.has(css) || typeof document === 'undefined') return
  try {
    const response = await load(themeAddress(css))
    if (!response.ok) return
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(await response.text())
    sheets.set(css, sheet)
  } catch {
    // The page can be read without its theme.
  }
}

/** Puts one theme in the place of another. */
export async function showTheme(css: string | null): Promise<void> {
  wanted = css
  if (css && !sheets.has(css)) {
    await prepareTheme(css)
    if (wanted !== css) return
  }
  const sheet = css ? sheets.get(css) ?? null : null
  // The element from the first answer stays if its CSS could not be fetched a second time.
  if (css && !sheet) return
  // Almost first, because the rules of a page come after those of its theme.
  const others = document.adoptedStyleSheets.filter((other) => other !== shown && !below.has(other))
  document.adoptedStyleSheets = [...below, ...(sheet ? [sheet] : []), ...others]
  shown = sheet
  document.getElementById('theme-css')?.remove()
}
