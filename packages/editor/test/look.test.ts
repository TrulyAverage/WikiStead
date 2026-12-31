import { coreRegistry, type PageDocument } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import { elementLook, renderDocument } from '@wikistead/render'
import * as fc from 'fast-check'
import type { DOMOutputSpec, Node } from 'prosemirror-model'
import { expect, test } from 'vitest'
import { toEditor } from '../src/index.ts'
import { schema } from './helpers.ts'

/** Class names without the numbers that a page gives to its own rules. */
const names = (text: string) => text.split(' ').filter((name) => name !== '' && !/^ws-v\d/.test(name))

function classesInEditor(node: Node): string[] {
  const spec = node.type.spec.toDOM!(node) as DOMOutputSpec & { [index: number]: unknown }
  const attributes = spec[1] as Record<string, string> | undefined
  return names(attributes && typeof attributes === 'object' && !Array.isArray(attributes) ? attributes.class ?? '' : '')
}

test('an element in the editor has the classes it has on the page', async () => {
  await fc.assert(fc.property(arbitraryDocument(coreRegistry), (document: PageDocument) => {
    toEditor(document, schema).descendants((node) => {
      if (node.isText || registryPlacement(node) !== 'block') return
      const settings = node.attrs.settings
      const look = elementLook({ type: node.type.name, settings }, coreRegistry).filter((part) => typeof part === 'string')
      const shown = classesInEditor(node)
      expect(shown, node.type.name).toEqual(expect.arrayContaining(look))
      if (look.length === 0) return
      const children = node.type.name === 'image' || node.isLeaf ? [] : [{ type: 'paragraph' }]
      if (typeof coreRegistry.get(node.type.name)!.content === 'object') return
      const { html } = renderDocument({ version: 1, children: [{ type: node.type.name, settings, children }] }, { registry: coreRegistry, pageExists: () => true, resolveFile: () => null })
      const onPage = [...html.matchAll(/ class="([^"]*)"/g)].map((match) => names(match[1]!))
      expect(onPage.some((classes) => look.every((name) => classes.includes(name))), html).toBe(true)
    })
  }), { numRuns: 200 })
})
const registryPlacement = (node: Node) => coreRegistry.get(node.type.name)!.placement
