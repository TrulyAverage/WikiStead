import { type CssProblem, type CssRule, isStable, isStableProperty } from '@wikistead/theme'

const MOST = 50
/** What can show that something has the focus when there is no outline. */
const SIGNS = /^(box-shadow|border|background|text-decoration|filter|scale|transform)/
/** In units that always have the same size. */
const SMALLEST: Record<string, number> = { px: 12, rem: 0.75, pt: 9 }

const isSmall = (size: string) => {
  const [, number, unit] = /^(\d*\.?\d+)(px|rem|pt)$/.exec(size) ?? []
  return unit !== undefined && Number(number) > 0 && Number(number) < SMALLEST[unit]!
}
/** Parts that only some browsers know say so in their name. */
const isForOthers = (name: string) => /^-|:-/.test(name)

interface Browser {
  property(name: string, value: string): boolean
  selector(selector: string): boolean
}
const here: Browser = { property: (name, value) => CSS.supports(name, value), selector: (selector) => CSS.supports(`selector(${selector})`) }

/** What this browser does not know, and what makes pages harder to use. Nothing of it stops someone from publishing. */
export function hintsFor(rules: CssRule[], browser = here): CssProblem[] {
  const hints: CssProblem[] = []
  for (const { selector, declarations, line, column } of rules) {
    if (selector !== '' && !isForOthers(selector) && !browser.selector(selector)) hints.push({ line, column, message: 'This browser does not understand this selector, so it leaves out the whole rule.' })
    for (const [, name] of selector.matchAll(/\.(ws-[\w-]+)/g)) {
      const known = isStable(name!)
      if (known !== true) hints.push({ line, column, message: known === false ? `“.${name}” can mean something else after the next change to a page or to WikiStead. Use a name from the list.` : `Nothing has the class “.${name}”. The list has the names there are.` })
    }
    for (const { property, value, line, column } of declarations) {
      const hint = (message: string) => hints.push({ line, column, message })
      if (!isStableProperty(property)) hint(`Nothing uses “${property}”. Names of your own should not start with --ws-.`)
      if (property.startsWith('--') || isForOthers(property)) continue
      if (!browser.property(property, 'initial')) hint(`This browser does not know “${property}”.`)
      else if (!/\b(var|env|attr)\(|(^|[\s,(])-(webkit|moz)-/i.test(value) && !browser.property(property, value)) hint(`This browser does not understand “${value.length > 60 ? `${value.slice(0, 60)}…` : value}” for ${property}.`)
      if (/^outline(-style|-width)?$/.test(property) && /^(0|none)\b/i.test(value) && !declarations.some(({ property, value }) => SIGNS.test(property) && !/^(0|none)$/i.test(value))) {
        hint('People who use the keyboard no longer see where they are. Give them another sign of it in the same rule.')
      }
      if ((property === 'font-size' && isSmall(value)) || (property === 'font' && value.split(/[\s/]/).some(isSmall))) hint('Text smaller than 12 pixels is hard to read for many people.')
    }
    if (hints.length >= MOST) return hints.slice(0, MOST)
  }
  return hints
}
