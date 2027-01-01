/// <reference path="./css-tree.d.ts" />
import type { CssNode } from 'css-tree'
import generate from 'css-tree/generator'
import parse from 'css-tree/parser'
import walk from 'css-tree/walker'
import { OPTIONS, PROPERTIES } from './css.ts'
import { FONTS } from './fonts.ts'
import { allValues, themeSettings } from './settings.ts'

/** A place where a setting shows. The browser may split the property into more parts. */
export interface ControlUse {
  setting: string
  selector: string
  property: string
}

/** What images bring along, which depends on several settings at once. */
const BY_HAND: ControlUse[] = [
  { setting: 'backdropRepeat', selector: '.ws-area', property: 'background-repeat' },
  { setting: 'bannerPlace', selector: '.ws-layout::before', property: 'background-position' },
  { setting: 'headerSurface', selector: '.ws-header > :is(.ws-name, .ws-description)', property: 'background-color' },
  { setting: 'menuSurface', selector: '.ws-menu > .ws-fold', property: 'background-color' },
  { setting: 'logoPlace', selector: '.ws-name:has(> .ws-logo)', property: 'flex-direction' },
]

const filled = new Map<string, string[]>([['--ws-logo-size', ['logoSize']], ['--ws-logo-place', ['logoPlace']]])
const fills = (property: string, setting: string) => {
  const settings = filled.get(property) ?? []
  if (!settings.includes(setting)) filled.set(property, [...settings, setting])
}
const usual = allValues({})
const sample = (setting: string) => (themeSettings[setting]!.kind === 'font' ? Object.keys(FONTS)[0] : usual[setting])
for (const [setting, write] of Object.entries(PROPERTIES)) for (const property of Object.keys(write(sample(setting) as never))) fills(property, setting)
for (const [setting, options] of Object.entries(OPTIONS)) {
  for (const { '': area = '' } of Object.values(options)) for (const [property] of area.matchAll(/--[\w-]+(?=:)/g)) fills(property, setting)
}

/** The settings that fill a custom property. */
export const settingsSet = (property: string): string[] => filled.get(property) ?? []

/** The part of a short form that a setting fills. `place` is the number of its value among those of the property. */
function partsOf(property: string, setting: string, place: number, values: number): string[] {
  const isColor = themeSettings[setting]!.kind === 'color'
  if (property === 'font') return [PROPERTIES[setting] && setting.endsWith('Size') ? 'font-size' : setting.endsWith('Leading') ? 'line-height' : 'font-family']
  if (/^border(-(top|right|bottom|left))?$/.test(property)) return [`${property}-${isColor ? 'color' : 'width'}`]
  if (property === 'background') return ['background-color']
  if ((property === 'padding' || property === 'margin') && values === 2) return (place === 0 ? ['top', 'bottom'] : ['right', 'left']).map((side) => `${property}-${side}`)
  if (property === 'gap' && values === 2) return [place === 0 ? 'row-gap' : 'column-gap']
  return [property]
}

/** Finds out where the settings show, from the style sheets that use their custom properties and from what each option adds. */
export function readUses(sheets: string[]): ControlUse[] {
  const uses = [...BY_HAND]
  const add = (setting: string, selector: string, property: string) => {
    if (!uses.some((use) => use.setting === setting && use.selector === selector && use.property === property)) uses.push({ setting, selector, property })
  }
  for (const sheet of sheets) {
    const tree = parse(sheet, { parseCustomProperty: true }) as CssNode
    if (tree.type !== 'StyleSheet') continue
    for (const rule of tree.children) {
      if (rule.type !== 'Rule') continue
      const selector = generate(rule.prelude)
      for (const declaration of rule.block.children) {
        if (declaration.type !== 'Declaration' || declaration.value.type !== 'Value') continue
        const { property } = declaration
        const values = declaration.value.children.toArray()
        values.forEach((value, place) => walk(value, { enter(this: { skip: symbol }, node: CssNode) {
          if (node.type !== 'Function') return
          // What stands behind a comma in `var()` only counts without the first, and the parser leaves it as text.
          const settings = node.name === 'var' && node.children.first?.type === 'Identifier' ? settingsSet(node.children.first.name) : []
          for (const setting of settings) for (const part of partsOf(property, setting, place, values.length)) add(setting, selector, part)
          if (node.name !== 'color-mix') return
          walk(node, (inner: CssNode) => {
            if (inner.type === 'Function' && inner.name === 'var' && inner.children.first?.type === 'Identifier' && settingsSet(inner.children.first.name).includes('tint')) add('tint', selector, 'background-color')
          })
          return this.skip
        } } as never))
      }
    }
  }
  for (const [setting, options] of Object.entries(OPTIONS)) {
    for (const rules of Object.values(options)) {
      for (const [selector, declarations] of Object.entries(rules)) {
        if (selector === '') continue
        const block = parse(declarations, { context: 'declarationList' }) as CssNode
        if (block.type !== 'DeclarationList') continue
        for (const declaration of block.children) if (declaration.type === 'Declaration') add(setting, selector, declaration.property === 'background' ? 'background-color' : declaration.property)
      }
    }
  }
  return uses
}
