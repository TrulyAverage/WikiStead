import { type CompiledCss, type CssRule, themeCss, type ThemeValues } from '@wikistead/theme'
import { createAsker } from '#lib/asker.ts'
import type { Answer, Question } from './css-worker.ts'

const PAUSE = 300

/** The style sheet of the page in the editor. Settings change it at once, and CSS a moment after the last key. */
export function liveSheet(took: (compiled: CompiledCss, rules: CssRule[]) => void) {
  const sheet = new CSSStyleSheet()
  // First, because the rules of a page come after those of its theme.
  document.adoptedStyleSheets = [sheet, ...document.adoptedStyleSheets]
  const asker = createAsker<Question, Answer>(() => new Worker(new URL('./css-worker.ts', import.meta.url), { type: 'module' }))
  let controls = ''
  let css = ''
  let waiting: ReturnType<typeof setTimeout> | undefined
  let latest = 0
  /** What is asked, until there is an answer. */
  let asked: Promise<void> = Promise.resolve()
  let current = () => ''

  /** While someone types, the last answer stays, so the page does not flicker with every half-written rule. */
  async function read(): Promise<void> {
    clearTimeout(waiting)
    waiting = undefined
    const number = ++latest
    const answer = await asker.ask({ source: current() })
    if (!answer || number !== latest) return
    css = answer.compiled.css
    sheet.replaceSync(controls + css)
    took(answer.compiled, answer.rules)
  }
  return {
    show(values: ThemeValues): void {
      controls = themeCss(values, 'draft')
      sheet.replaceSync(controls + css)
    },
    /** Shows the CSS that `source` gives in a moment, when nobody types. */
    write(source: () => string): void {
      current = source
      latest++
      clearTimeout(waiting)
      waiting = setTimeout(() => { asked = read() }, PAUSE)
    },
    /** Shows it now, and waits until that is done. */
    async settle(source: () => string = current): Promise<void> {
      if (source !== current || waiting !== undefined) {
        current = source
        asked = read()
      }
      await asked
    },
    remove(): void {
      clearTimeout(waiting)
      latest++
      asker.end()
      document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet)
    },
  }
}

/** Puts the focus on the control for a setting. Of several options, on the chosen one. */
export function focusSetting(name: string): void {
  (document.querySelector<HTMLElement>(`[name="set:${name}"]:checked`) ?? document.getElementById(`set-${name}`))?.focus()
}
