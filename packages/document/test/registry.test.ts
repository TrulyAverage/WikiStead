import { expect, test } from 'vitest'
import { checkSetting, coreElements, coreRegistry, createRegistry } from '../src/index.ts'

test('core elements are exactly those in the design', () => {
  expect(coreElements.map((e) => e.type).sort()).toEqual(
    ['box', 'break', 'code', 'collapsible', 'column', 'columns', 'divider', 'footnote', 'gallery', 'heading', 'image',
      'infobox', 'list', 'listItem', 'paragraph', 'quote', 'tab', 'table', 'tableCell', 'tableRow', 'tabs', 'toc'],
  )
})

test('every optional setting has a valid default', () => {
  for (const element of coreElements) {
    for (const [name, setting] of Object.entries(element.settings)) {
      if ('required' in setting && setting.required) continue
      expect(checkSetting(setting, setting.default), `${element.type}.${name}`).toBeNull()
    }
  }
})

test('every named child element exists', () => {
  for (const element of coreElements) {
    if (typeof element.content === 'string') continue
    for (const child of element.content.only) expect(coreRegistry.get(child), child).toBeDefined()
  }
})

test('layout and media elements share the style settings', () => {
  for (const type of ['image', 'gallery', 'columns', 'box', 'infobox', 'tabs', 'collapsible']) {
    expect(Object.keys(coreRegistry.get(type)!.settings), type).toEqual(
      expect.arrayContaining(['color', 'border', 'spacing', 'width', 'align', 'phone']),
    )
  }
  expect(coreRegistry.get('infobox')!.settings.align!.default).toBe('right')
})

test('a registry refuses two elements with the same type', () => {
  const box = coreRegistry.get('box')!
  expect(() => createRegistry([box, box])).toThrow(/box/)
})

test('looking up a built-in object property finds nothing', () => {
  expect(coreRegistry.get('constructor')).toBeUndefined()
  expect(coreRegistry.get('nope')).toBeUndefined()
})
