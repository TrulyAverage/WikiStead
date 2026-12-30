import { coreRegistry } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'
import { expect, test } from 'vitest'
import { excerptOf } from '../src/index.ts'

const excerpt = (markup: string, length = 60) => {
  const result = parseMarkup(markup, coreRegistry)
  if (!result.ok) throw new Error(result.problems[0]!.message)
  return excerptOf(result.document, length)
}

test('an excerpt starts with the text of the page', () => {
  expect(excerpt(':::infobox{title="Skerry"}\n**Type:** Island\n:::\n\nA small island.:footnote[Very small.] It has *two*\\\npeaks.')).toBe('A small island. It has two peaks.')
  expect(excerpt(':::infobox\nOnly this.\n:::')).toBe('Only this.')
  expect(excerpt('One two three four five', 12)).toBe('One two…')
  expect(excerpt('')).toBe('')
})
