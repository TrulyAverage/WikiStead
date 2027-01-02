// @vitest-environment jsdom
import { coreElements, coreRegistry, createRegistry, normalizeDocument, type PageDocument } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import { ELEMENT_STARTERS, parseTemplate, type Template } from '@wikistead/elements'
import { parseMarkup, serializeMarkup } from '@wikistead/markup'
import * as fc from 'fast-check'
import type { Node } from 'prosemirror-model'
import { type Command, EditorState, NodeSelection, TextSelection } from 'prosemirror-state'
import { describe, expect, test, vi } from 'vitest'
import { changeSettings, createSchema, describeMove, duplicateElement, elementsAround, fromEditor, insertElement, keepShape, KEYS, moveElement, removeElement, toEditor } from '../src/index.ts'
import { paste, readClipboard, writeClipboard } from '../src/paste.ts'
import { elementSamples } from '../src/samples.ts'
import { createVisualEditor, type InsertMenu } from '../src/visual.ts'

function template(name: string, { label, about, fields, code }: Pick<Template, 'label' | 'about' | 'fields'> & { code: string }): Template {
  const read = parseTemplate(code, fields, 'any')
  if (!read.ok) throw new Error(JSON.stringify(read.problems))
  return { name, label, about, fields, content: read.content, document: read.document }
}
const card = template('card', ELEMENT_STARTERS.card)
const badge = template('badge', { label: 'Badge', about: '', fields: [{ name: 'text', label: 'Text', kind: 'text', start: '', help: '', required: false }], code: '**[text]**\n' })
const elements = [badge, card]
const registry = createRegistry(coreElements, { elements, kept: ['gone'] })
const schema = createSchema(registry)
const plainSchema = createSchema(coreRegistry)

function page(markup: string): PageDocument {
  const result = parseMarkup(markup, registry)
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return result.document
}
const write = (doc: Node, known = registry) => serializeMarkup(fromEditor(doc).document, known).trim()
const start = (markup: string, within = schema) => EditorState.create({ doc: toEditor(page(markup), within), plugins: [keepShape()] })
function find(doc: Node, type: string): number {
  let found = -1
  doc.descendants((node, position) => { if (found < 0 && (node.type.name === type || node.attrs.type === type)) found = position })
  return found
}
const select = (state: EditorState, type: string) => state.apply(state.tr.setSelection(NodeSelection.create(state.doc, find(state.doc, type))))
function run(state: EditorState, command: Command): EditorState {
  let after = state
  expect(command(state, (tr) => { after = state.apply(tr) })).toBe(true)
  after.doc.check()
  return after
}
const MARA = ':::card{name="Mara" side="Villain"}\nKeeper of the light.\n:::'

describe('own elements as a document', () => {
  test('every page comes back unchanged', async () => {
    await fc.assert(fc.property(arbitraryDocument(registry), (document) => {
      const doc = toEditor(document, schema)
      doc.check()
      expect(fromEditor(doc).document).toEqual(normalizeDocument(document, registry))
    }), { numRuns: 1000 })
  })

  test('only elements with a place for content, or with content, have room for text', () => {
    const names = (markup: string) => start(markup).doc.children.map((node) => [node.type.name, node.attrs.type])
    expect(names(':::card\n:::')).toEqual([['own', 'own:card']])
    expect(names('::badge{text="A"}')).toEqual([['ownAlone', 'own:badge']])
    // What someone wrote stays, even if the element has no place for it any more.
    expect(names(':::badge\nText\n:::')).toEqual([['own', 'own:badge']])
    expect(names(':::gone{old="1"}\nText\n:::')).toEqual([['own', 'own:gone']])
    expect(names('::gone{old="1"}')).toEqual([['ownAlone', 'own:gone']])
  })

  test('values can be changed if their field allows it', () => {
    const state = start(MARA)
    const change = (name: string, value: string | boolean) => changeSettings(0, { [name]: value })
    expect(write(run(state, change('name', 'Mara & "Lind"')).doc)).toContain('name="Mara &amp; &quot;Lind&quot;"')
    expect(write(run(state, change('link', 'tale:tide')).doc)).toContain('link="tale:tide"')
    // The start value needs no mention, but emptying a field that has one does.
    expect(write(run(state, change('side', 'Hero')).doc)).not.toContain('side')
    expect(write(run(state, change('side', '')).doc)).toContain('side=""')
    for (const [name, value] of [['side', 'Pirate'], ['color', 'nope'], ['link', 'a b'], ['nothing', 'x'], ['name', 'a\nb'], ['name', 'x'.repeat(2001)], ['name', true]] as const) expect(change(name, value)(state), String(name)).toBe(false)
  })

  test('a new one has the cursor inside if there is room', () => {
    const state = run(start(''), insertElement('own:card'))
    expect(state.selection).toBeInstanceOf(TextSelection)
    expect(elementsAround(state).map(({ type }) => type)).toEqual(['own:card', 'paragraph'])
    expect(run(start(''), insertElement('own:badge')).selection).toBeInstanceOf(NodeSelection)
  })

  test('they move, multiply and go like other elements', () => {
    const before = select(start(`First.\n\n${MARA}`), 'own:card')
    const moved = run(before, moveElement('up'))
    expect(write(moved.doc)).toBe(`${MARA}\n\nFirst.`)
    expect(describeMove(before, moved, 8)).toBe('Character card moved up, now 1 of 2')
    expect(write(run(before, duplicateElement).doc)).toBe(`First.\n\n${MARA}\n\n${MARA}`)
    expect(write(run(before, removeElement).doc)).toBe('First.')
    const gone = select(start('First.\n\n:::gone{old="1"}\nText\n:::'), 'own:gone')
    expect(write(run(gone, moveElement('up')).doc)).toBe(':::gone{old="1"}\nText\n:::\n\nFirst.')
    expect(write(run(gone, removeElement).doc)).toBe('First.')
  })

  test('deleting backwards from the start of its content selects it first', () => {
    const state = start(`First.\n\n${MARA}`)
    const inside = state.apply(state.tr.setSelection(TextSelection.create(state.doc, find(state.doc, 'own:card') + 2)))
    const selected = run(inside, KEYS.Backspace!)
    expect(selected.selection).toBeInstanceOf(NodeSelection)
    expect(write(selected.doc)).toBe(`First.\n\n${MARA}`)
    expect(write(run(selected, KEYS.Backspace!).doc)).toBe('First.')
  })
})

describe('copying', () => {
  const put = (state: EditorState, html: string) => {
    const read = readClipboard(html, state.schema, 'https://skerry.example')
    return { missing: read.missing, state: run(state, paste(read.slice, () => {})) }
  }
  const html = (markup: string, type: string) => writeClipboard(select(start(markup), type).selection.content(), 'https://skerry.example').html

  test('an element keeps its fields and content', () => {
    for (const [markup, type] of [[MARA, 'own:card'], ['::badge{text="A"}', 'own:badge'], [':::gone{old="1"}\nText\n:::', 'own:gone'], [':::box\n::badge{text="B"}\n:::', 'box']] as const) {
      const { state, missing } = put(start(''), html(markup, type))
      expect(write(state.doc)).toBe(markup)
      expect(missing).toEqual([])
    }
  })

  test('a wiki without the element keeps what is in it', () => {
    const { state, missing } = put(start('', plainSchema), html(MARA, 'own:card'))
    expect(write(state.doc, coreRegistry)).toBe('Keeper of the light.')
    expect(missing).toEqual(['card'])
  })

  test('values that could not be stored are left out', () => {
    const settings = JSON.stringify({ name: 'Mara', side: 3, 'A b': 'x', role: 'a\u0000b' }).replaceAll('"', '&quot;')
    const { state } = put(start(''), `<div data-ws-slice="0 0"><div data-ws="own:card" data-ws-settings="${settings}"><p data-ws="paragraph">Text</p></div></div>`)
    expect(write(state.doc)).toBe(':::card{name="Mara"}\nText\n:::')
  })
})

test('examples to insert as code', () => {
  const found = elementSamples(registry)
  const own = found.filter(({ own }) => own)
  expect(own.map(({ label, about, markup }) => [label, about, markup])).toEqual([
    ['Badge', '', '::badge{text=""}'],
    ['Character card', card.about, ':::card{name="" portrait="" side="Hero" color="teal" first-seen="" link=""}\nText\n:::'],
  ])
  expect(found.slice(-2)).toEqual(own)
  for (const { markup } of own) expect(parseMarkup(markup, registry)).toMatchObject({ ok: true })
})

describe('the view', () => {
  function open(markup: string, { templates = elements as Template[], images = {} as Record<string, { url: string; width: number; height: number }> } = {}) {
    Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect ??= () => new DOMRect()
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver
    let menu: InsertMenu | null = null
    const host = document.body.appendChild(document.createElement('div'))
    const drawn = new Set<string>()
    const editor = createVisualEditor(host, {
      document: page(markup), label: 'Text', describedBy: '', registry, lookUp: async ({ images: names }) => ({ missing: ['/nowhere'], images: Object.fromEntries(names.flatMap((name) => (images[name] ? [[name, images[name]]] : []))) }),
      template: (name) => templates.find((element) => element.name === name) ?? null, drawn: (names) => { for (const name of names) drawn.add(name) },
      changed() {}, selected() {}, title() {}, note() {}, link() {}, say() {}, notice() {}, menu: (next) => { menu = next }, pick() {}, image() {},
    })
    return { editor, host, drawn, menu: () => menu }
  }

  test('shows what the page shows, with the content in its place', () => {
    const { editor, host, drawn } = open(MARA)
    const shown = host.querySelector('.ws-held')!
    expect(shown.querySelector('.ws-in-card > .ws-own.ws-own-card .ws-infobox .ws-title')!.textContent).toBe('Mara')
    expect(shown.textContent).toContain('Side: Villain')
    expect([...drawn]).toEqual(['card'])
    // Only the content can be typed into.
    const body = shown.querySelector('.ws-own > .ws-body')!
    expect(body.textContent).toBe('Keeper of the light.')
    expect(shown.querySelector('.ws-infobox')!.getAttribute('contenteditable')).toBe('false')
    expect(body.closest('[contenteditable]')).toBe(editor.view.dom)
    editor.view.dispatch(editor.view.state.tr.insertText('New', 2))
    expect(body.textContent).toBe('NewKeeper of the light.')
    editor.run(changeSettings(0, { name: 'Ada' }))
    expect(shown.querySelector('.ws-title')!.textContent).toBe('Ada')
    expect(shown.contains(body)).toBe(true)
    editor.destroy()
  })

  test('says what is missing and where content is not shown', () => {
    const { editor, host } = open(':::gone{old="1"}\nKept.\n:::\n\n:::badge{text="A"}\nHidden.\n:::\n\n::badge')
    const [gone, lost, empty] = host.querySelectorAll('.ws-held')
    expect(gone!.textContent).toContain('This wiki has no element called "gone".')
    expect(gone!.textContent).toContain('old: 1')
    expect(gone!.querySelector('.ws-body')!.textContent).toBe('Kept.')
    expect(lost!.querySelector('.ws-hint')!.textContent).toBe('Badge has no place for this, so the page does not show it:')
    expect(lost!.querySelector('.ws-body')!.textContent).toBe('Hidden.')
    expect(empty!.textContent).toContain('Badge shows nothing yet. Fill in its fields.')
    editor.destroy()
  })

  test('pictures and links are looked up', async () => {
    vi.useFakeTimers()
    const { editor, host } = open(':::card{name="Mara" portrait="mara.png" link="nowhere" color="#123456"}\n:::\n\n:::card{portrait="lost.png"}\n:::', { images: { 'mara.png': { url: '/mara.png', width: 3, height: 4 } } })
    expect(host.querySelector('.ws-missing-file')).toBeNull()
    await vi.advanceTimersByTimeAsync(1000)
    const [mara, other] = host.querySelectorAll('.ws-held')
    expect(mara!.querySelector('img')!.getAttribute('src')).toBe('/mara.png')
    expect(mara!.querySelector('a')!.classList.contains('ws-missing')).toBe(true)
    expect(mara!.querySelector<HTMLElement>('.ws-infobox')!.style.getPropertyValue('--ws-accent')).toBe('#123456')
    expect(other!.textContent).toContain('Image not found: lost.png')
    editor.destroy()
    vi.useRealTimers()
  })

  test('the list after a slash has them at the end', () => {
    const { editor, menu } = open('')
    editor.view.someProp('handleTextInput', (handle) => handle(editor.view, 1, 1, '/', () => editor.view.state.tr))
    expect(menu()!.entries.slice(-2).map(({ name, about, own }) => [name, about, own])).toEqual([['Badge', '', true], ['Character card', card.about, true]])
    editor.destroy()
  })
})
