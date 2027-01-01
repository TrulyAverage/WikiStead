import { themeCss, type ThemeValues } from '@wikistead/theme'

/** The style sheet of the page in the editor, which changes with every input. */
export function liveSheet(): { show(values: ThemeValues): void; remove(): void } {
  const sheet = new CSSStyleSheet()
  // First, because the rules of a page come after those of its theme.
  document.adoptedStyleSheets = [sheet, ...document.adoptedStyleSheets]
  return {
    show: (values) => sheet.replaceSync(themeCss(values, 'draft')),
    remove() { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet) },
  }
}

/** Puts the focus on the control for a setting. Of several options, on the chosen one. */
export function focusSetting(name: string): void {
  (document.querySelector<HTMLElement>(`[name="set:${name}"]:checked`) ?? document.getElementById(`set-${name}`))?.focus()
}
