import { compileCss, type CssProblem, themeCss, type ThemeContent } from '@wikistead/theme'

/** The style sheet of the page in the editor, which changes with every input. Showing something returns the mistakes in its CSS. */
export function liveSheet(): { show(content: ThemeContent): CssProblem[]; remove(): void } {
  const sheet = new CSSStyleSheet()
  // First, because the rules of a page come after those of its theme.
  document.adoptedStyleSheets = [sheet, ...document.adoptedStyleSheets]
  let known: { source: string; css: string; problems: CssProblem[] } = { source: '', css: '', problems: [] }
  return {
    show({ values, css: source }) {
      if (source !== known.source) known = { source, ...compileCss(source, 'draft') }
      sheet.replaceSync(themeCss(values, 'draft') + known.css)
      return known.problems
    },
    remove() { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet) },
  }
}

/** Puts the focus on the control for a setting. Of several options, on the chosen one. */
export function focusSetting(name: string): void {
  (document.querySelector<HTMLElement>(`[name="set:${name}"]:checked`) ?? document.getElementById(`set-${name}`))?.focus()
}
