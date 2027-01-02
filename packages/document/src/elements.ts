import { isOwnName } from './own.ts'
import { createRegistry } from './registry.ts'
import type { ElementDeclaration, SettingDeclaration } from './types.ts'

const title = (required: boolean): SettingDeclaration => ({
  label: 'Title', kind: 'text', default: '', maxLength: 200, required,
})

function style(align: 'left' | 'right' = 'left'): Record<string, SettingDeclaration> {
  return {
    color: { label: 'Color', kind: 'color', default: '' },
    border: { label: 'Border', kind: 'choice', default: 'none', options: ['none', 'thin', 'thick'] },
    spacing: { label: 'Spacing', kind: 'choice', default: 'medium', options: ['none', 'small', 'medium', 'large'] },
    width: { label: 'Width', kind: 'length', default: '' },
    align: { label: 'Alignment', kind: 'choice', default: align, options: ['left', 'center', 'right'] },
    phone: { label: 'On phones', kind: 'choice', default: 'stack', options: ['stack', 'shrink', 'hide'] },
  }
}

export const coreElements: ElementDeclaration[] = [
  { type: 'paragraph', label: 'Paragraph', group: 'text', placement: 'block', content: 'inline', settings: {} },
  {
    type: 'heading', label: 'Heading', group: 'text', placement: 'block', content: 'inline', allowsBreaks: false,
    settings: { level: { label: 'Level', kind: 'number', default: 2, min: 2, max: 6 } },
  },
  {
    type: 'list', label: 'List', group: 'text', placement: 'block', content: { only: ['listItem'], min: 1 },
    settings: {
      ordered: { label: 'Numbered', kind: 'toggle', default: false },
      start: { label: 'First number', kind: 'number', default: 1, min: 0, max: 999_999 },
    },
  },
  { type: 'listItem', label: 'List item', group: 'text', placement: 'child', content: 'blocks', settings: {} },
  { type: 'quote', label: 'Quote', group: 'text', placement: 'block', content: 'blocks', settings: {} },
  {
    type: 'code', label: 'Code', group: 'text', placement: 'block', content: 'plain',
    settings: { language: { label: 'Language', kind: 'text', default: '', maxLength: 40 } },
  },
  { type: 'divider', label: 'Divider', group: 'text', placement: 'block', content: 'none', settings: {} },
  { type: 'footnote', label: 'Footnote', group: 'text', placement: 'inline', content: 'inline', settings: {} },
  { type: 'break', label: 'Line break', group: 'text', placement: 'inline', content: 'none', settings: {} },
  {
    type: 'image', label: 'Image', group: 'media', placement: 'block', content: 'none',
    settings: {
      file: { label: 'File', kind: 'image', default: '', required: true },
      alt: { label: 'Description', kind: 'text', default: '', maxLength: 500 },
      caption: { label: 'Caption', kind: 'text', default: '', maxLength: 500 },
      ...style(),
    },
  },
  {
    type: 'gallery', label: 'Gallery', group: 'media', placement: 'block', content: { only: ['image'], min: 1 },
    settings: style(),
  },
  {
    type: 'columns', label: 'Columns', group: 'layout', placement: 'block', content: { only: ['column'], min: 1 },
    settings: style(),
  },
  {
    type: 'column', label: 'Column', group: 'layout', placement: 'child', content: 'blocks',
    settings: { width: { label: 'Width', kind: 'length', default: '' } },
  },
  {
    type: 'box', label: 'Box', group: 'layout', placement: 'block', content: 'blocks',
    settings: { title: title(false), ...style() },
  },
  {
    type: 'infobox', label: 'Info box', group: 'layout', placement: 'block', content: 'blocks',
    settings: {
      title: title(false),
      image: { label: 'Image', kind: 'image', default: '' },
      ...style('right'),
    },
  },
  {
    type: 'tabs', label: 'Tabs', group: 'layout', placement: 'block', content: { only: ['tab'], min: 1 },
    settings: style(),
  },
  {
    type: 'tab', label: 'Tab', group: 'layout', placement: 'child', content: 'blocks',
    settings: { title: title(true) },
  },
  {
    type: 'collapsible', label: 'Collapsible section', group: 'layout', placement: 'block', content: 'blocks',
    settings: {
      title: title(true),
      open: { label: 'Open at first', kind: 'toggle', default: false },
      ...style(),
    },
  },
  { type: 'table', label: 'Table', group: 'data', placement: 'block', content: { only: ['tableRow'], min: 1 }, settings: {} },
  {
    type: 'tableRow', label: 'Table row', group: 'data', placement: 'child', content: { only: ['tableCell'], min: 1 },
    settings: {},
  },
  {
    type: 'tableCell', label: 'Table cell', group: 'data', placement: 'child', content: 'inline', allowsBreaks: false,
    settings: {
      align: { label: 'Alignment', kind: 'choice', default: 'none', options: ['none', 'left', 'center', 'right'] },
    },
  },
  {
    type: 'toc', label: 'Table of contents', group: 'generated', placement: 'block', content: 'none',
    settings: { depth: { label: 'Deepest level', kind: 'number', default: 3, min: 2, max: 6 } },
  },
]

export const coreRegistry = createRegistry(coreElements)
/** Accepts every own element, for work on pages that were checked when they were saved. */
export const openRegistry = createRegistry(coreElements, 'any')

/** Names that mean something in code or in addresses. */
const RESERVED = ['text', 'page-list', 'show', 'content', 'new', 'css']

/** Returns what is wrong with the name of a new own element, or null. */
export function checkElementName(name: string): string | null {
  if (!isOwnName(name)) return 'A name has 2 to 40 characters: small letters a to z, digits, and single hyphens between them. It starts with a letter, and not with own-.'
  return RESERVED.includes(name) || coreRegistry.get(name) ? `The name ${name} is already used by WikiStead.` : null
}
