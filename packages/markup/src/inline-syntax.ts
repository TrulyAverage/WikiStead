import type { Code, Construct, ConstructRecord, State, Token } from 'micromark-util-types'

const COLON = 58
const OPENING_BRACKET = 91
const BACKSLASH = 92
const CLOSING_BRACKET = 93
const BACKTICK = 96

const MAXIMUM_BRACKET_DEPTH = 32

/**
 * Reads `:name[content]` inside text, for known names only, so that text such as `Re:Zero` or `note:this` is left
 * alone. The tokens match those of micromark-extension-directive, which lets mdast-util-directive build the tree.
 * That package's own reader ends the content at a bracket inside inline code, and refuses long content.
 */
export function inlineElementSyntax(names: string[]): ConstructRecord {
  return { [COLON]: { name: 'inlineElement', tokenize: tokenizer(names) } }
}

function tokenizer(names: string[]): Construct['tokenize'] {
  return (effects, ok, nok) => {
    let name = ''
    let depth = 0
    let previous: Token | undefined
    return start

    function start(code: Code): State | undefined {
      effects.enter('directiveText')
      effects.enter('directiveTextMarker')
      effects.consume(code)
      effects.exit('directiveTextMarker')
      return beforeName
    }

    function beforeName(code: Code): State | undefined {
      if (code === null || !names.some((known) => known.codePointAt(0) === code)) return nok(code)
      effects.enter('directiveTextName')
      return inName(code)
    }

    function inName(code: Code): State | undefined {
      if (code === OPENING_BRACKET && names.includes(name)) {
        effects.exit('directiveTextName')
        effects.enter('directiveTextLabel')
        marker(code)
        return beforeContent
      }
      if (code === null || code < 0) return nok(code)
      name += String.fromCodePoint(code)
      if (!names.some((known) => known.startsWith(name))) return nok(code)
      effects.consume(code)
      return inName
    }

    function marker(code: Code): void {
      effects.enter('directiveTextLabelMarker')
      effects.consume(code)
      effects.exit('directiveTextLabelMarker')
    }

    function beforeContent(code: Code): State | undefined {
      if (code === CLOSING_BRACKET) return end(code)
      effects.enter('directiveTextLabelString')
      return lineStart(code)
    }

    function lineStart(code: Code): State | undefined {
      if (code === CLOSING_BRACKET && depth === 0) {
        effects.exit('directiveTextLabelString')
        return end(code)
      }
      const token = effects.enter('chunkText', { contentType: 'text', previous, _contentTypeTextTrailing: true })
      if (previous) previous.next = token
      previous = token
      return inContent(code)
    }

    function inContent(code: Code): State | undefined {
      if (code === null) return nok(code)
      if (isLineEnding(code)) {
        effects.consume(code)
        effects.exit('chunkText')
        return lineStart
      }
      if (code === BACKTICK) return effects.attempt(codeSpan, inContent, backticks)(code)
      if (code === OPENING_BRACKET && ++depth > MAXIMUM_BRACKET_DEPTH) return nok(code)
      if (code === CLOSING_BRACKET && depth-- === 0) {
        effects.exit('chunkText')
        effects.exit('directiveTextLabelString')
        return end(code)
      }
      effects.consume(code)
      return code === BACKSLASH ? afterBackslash : inContent
    }

    function afterBackslash(code: Code): State | undefined {
      if (code === null || code < 0) return inContent(code)
      effects.consume(code)
      return inContent
    }

    function backticks(code: Code): State | undefined {
      if (code !== BACKTICK) return inContent(code)
      effects.consume(code)
      return backticks
    }

    function end(code: Code): State | undefined {
      marker(code)
      effects.exit('directiveTextLabel')
      effects.exit('directiveText')
      return ok
    }
  }
}

/** Inline code on a single line, inside which brackets do not count. */
const codeSpan: Construct = {
  partial: true,
  tokenize(effects, ok, nok) {
    let opening = 0
    let closing = 0
    return open

    function open(code: Code): State | undefined {
      if (code !== BACKTICK) return inside(code)
      effects.consume(code)
      opening++
      return open
    }

    function inside(code: Code): State | undefined {
      if (code === null || isLineEnding(code)) return nok(code)
      if (code === BACKTICK) {
        closing = 0
        return close(code)
      }
      effects.consume(code)
      return inside
    }

    function close(code: Code): State | undefined {
      if (code === BACKTICK) {
        effects.consume(code)
        closing++
        return close
      }
      return closing === opening ? ok(code) : inside(code)
    }
  },
}

/** micromark represents line endings as -5, -4 and -3, and tabs as -2 and -1. */
function isLineEnding(code: Code): boolean {
  return code !== null && code < -2
}
