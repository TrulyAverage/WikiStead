import type { ElementRegistry } from '@wikistead/document'
import { directive } from 'micromark-extension-directive'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import { gfmTable } from 'micromark-extension-gfm-table'
import type { Code, Construct, Extension, State } from 'micromark-util-types'

const COLON = 58
const OPENING_BRACKET = 91

/** Elements with their own Markdown syntax. They have no `:::` form. */
export const MARKDOWN_ELEMENTS: ReadonlySet<string> = new Set([
  'paragraph', 'heading', 'list', 'listItem', 'quote', 'code', 'divider', 'table', 'tableRow', 'tableCell', 'text', 'break',
])

/** Names that may be written inside text as `:name[content]`. */
export function inlineNames(registry: ElementRegistry): string[] {
  return registry.all()
    .filter((element) => element.placement === 'inline' && element.content === 'inline' && !MARKDOWN_ELEMENTS.has(element.type))
    .map((element) => element.type)
}

/** The Markdown dialect. Indented code and link definitions are off, because they surprise people who only typed text. */
export function syntaxExtensions(registry: ElementRegistry): Extension[] {
  const directives = directive()
  return [
    { flow: directives.flow, text: { [COLON]: knownInlineDirective(directives, inlineNames(registry)) } },
    gfmTable(),
    gfmStrikethrough({ singleTilde: false }),
    { disable: { null: ['codeIndented', 'definition'] } },
  ]
}

/** Limits inline directives to known names, so that text such as `Re:Zero` or `note:this` is left alone. */
function knownInlineDirective(directives: Extension, names: string[]): Construct {
  const original = directives.text![COLON] as Construct
  const opening = knownOpening(names)
  return {
    ...original,
    tokenize(effects, ok, nok) {
      return effects.check(opening, effects.attempt(original, ok, nok), nok)
    },
  }
}

function knownOpening(names: string[]): Construct {
  return {
    partial: true,
    tokenize(effects, ok, nok) {
      let name = ''
      return start

      function start(code: Code): State | undefined {
        effects.enter('data')
        effects.consume(code)
        return inName
      }

      function inName(code: Code): State | undefined {
        if (code === OPENING_BRACKET && names.includes(name)) {
          effects.exit('data')
          return ok(code)
        }
        if (code === null || code < 0) return nok(code)
        name += String.fromCodePoint(code)
        if (!names.some((known) => known.startsWith(name))) return nok(code)
        effects.consume(code)
        return inName
      }
    },
  }
}
