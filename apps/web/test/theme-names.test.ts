import { coreRegistry, type ElementNode } from '@wikistead/document'
import { elementLook } from '@wikistead/render'
import { isStable } from '@wikistead/theme'
import { expect, test } from 'vitest'

test('themes can rely on the class of everything that an author can choose', () => {
  const classes = new Set<string>()
  for (const { type, settings } of coreRegistry.all()) {
    for (const [name, setting] of Object.entries(settings)) {
      for (const value of 'options' in setting ? setting.options as string[] : setting.kind === 'color' ? ['red', '#123456'] : []) {
        for (const part of elementLook({ type, settings: { [name]: value } } as ElementNode, coreRegistry)) if (typeof part === 'string') classes.add(part)
      }
    }
  }
  expect(classes.size).toBeGreaterThan(20)
  expect([...classes].filter((name) => isStable(name) === null)).toEqual([])
})
