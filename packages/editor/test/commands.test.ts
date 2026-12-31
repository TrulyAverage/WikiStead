import { coreRegistry, LIMITS, type Settings, validateDocument } from '@wikistead/document'
import { arbitraryDocument } from '@wikistead/document/testing'
import * as fc from 'fast-check'
import { history, undo } from 'prosemirror-history'
import type { Node } from 'prosemirror-model'
import { type Command, EditorState, NodeSelection, Selection, TextSelection } from 'prosemirror-state'
import { describe, expect, test } from 'vitest'
import {
  addChild, changeSettings, duplicateElement, elementsAround, fromEditor, indent, insertElement, insertNodes, keepShape, moveElement, outdent,
  removeElement, selectAround, setBlock, toEditor, toggleList, toggleMark, wrapIn,
} from '../src/index.ts'
import { markupOf, page, schema } from './helpers.ts'

/** A state for a page in which `‸` marks the cursor, or two of them the ends of a selection. */
function start(markup: string): EditorState {
  const doc = toEditor(page(markup), schema)
  const marks: number[] = []
  doc.descendants((node, position) => {
    if (node.isText) for (const { index } of node.text!.matchAll(/‸/g)) marks.push(position + index)
  })
  let state = EditorState.create({ doc, plugins: [history(), keepShape()] })
  if (marks.length > 0) {
    let tr = state.tr
    for (const mark of marks.toReversed()) tr = tr.delete(mark, mark + 1)
    const [from = 0, to = from + 1] = marks
    state = EditorState.create({ doc: tr.doc, plugins: state.plugins })
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, from, to - 1)))
  }
  return state
}
function run(state: EditorState, ...commands: Command[]): EditorState {
  for (const command of commands) {
    expect(command(state), 'command applies').toBe(true)
    command(state, (tr) => { state = state.apply(tr) })
    state.doc.check()
  }
  return state
}
const result = (state: EditorState) => markupOf(fromEditor(state.doc).document)
const after = (markup: string, ...commands: Command[]) => result(run(start(markup), ...commands))
function select(state: EditorState, type: string, number = 0): EditorState {
  return state.apply(state.tr.setSelection(NodeSelection.create(state.doc, find(state, type, number))))
}
function find(state: EditorState, type: string, number = 0): number {
  const found: number[] = []
  state.doc.descendants((node, position) => { if (node.type.name === type) found.push(position) })
  return found[number]!
}
const selected = (state: EditorState) => (state.selection instanceof NodeSelection ? state.selection.node : null)

describe('adding', () => {
  test('an element takes the place of an empty paragraph, or goes below the text', () => {
    const empty = EditorState.create({ doc: toEditor(page(''), schema) })
    expect(result(run(empty, insertElement('divider')))).toBe('---')
    expect(after('a‸b\n\nc', insertElement('divider'))).toBe('ab\n\n---\n\nc')
    expect(after(':::box\na‸\n:::', insertElement('box', { color: 'red' }))).toBe('::::box\na\n\n:::box{color="red"}\n:::\n::::')
    expect(after('| a‸ |\n| - |', insertElement('divider'))).toBe('| a |\n| - |\n\n---')
  })

  test('the cursor waits inside, and required settings are filled in', () => {
    const state = run(start('a‸'), insertElement('tabs'))
    expect(result(state)).toBe('a\n\n::::tabs\n:::tab{title="Title"}\n:::\n\n:::tab{title="Title 2"}\n:::\n::::')
    expect(elementsAround(state).map(({ type }) => type)).toEqual(['tabs', 'tab', 'paragraph'])
    const columns = run(start('a‸'), insertElement('columns'))
    expect(result(run(columns, (state, dispatch) => { dispatch?.(state.tr.insertText('x')); return true }))).toBe('a\n\n::::columns\n:::column\nx\n:::\n\n:::column\n:::\n::::')
  })

  test('footnotes go into the text, but not into each other or into code', () => {
    const state = run(start('a‸b'), insertElement('footnote'))
    expect(selected(state)?.type.name).toBe('footnote')
    expect(insertElement('footnote')(start('```\na‸\n```'))).toBe(false)
  })

  test('something added later does not move the cursor', () => {
    const image = { type: 'image', settings: { file: 'a.png' } }
    const state = run(start('a‸b\n\nc'), insertNodes([image], { keepSelection: true }))
    expect(result(state)).toBe('ab\n\n![](a.png)\n\nc'.replace('![](a.png)', markupOf({ version: 1, children: [image] })))
    expect(state.selection.from).toBe(2)
    expect(result(run(select(start(markupOf({ version: 1, children: [{ type: 'gallery', children: [image] }] })), 'image'), insertNodes([{ type: 'image', settings: { file: 'b.png' } }]))))
      .toBe(markupOf({ version: 1, children: [{ type: 'gallery', children: [image, { type: 'image', settings: { file: 'b.png' } }] }] }))
  })
})

describe('text', () => {
  test('kinds of text', () => {
    expect(after('a‸', setBlock('heading', { level: 3 }))).toBe('### a')
    expect(after('## a‸', setBlock('paragraph'))).toBe('a')
    expect(after('**a‸**', setBlock('code'))).toBe('```\na\n```')
    expect(after('‸a\n\nb‸', setBlock('heading'))).toBe('## a\n\n## b')
    expect(setBlock('heading')(start('| a‸ |\n| - |'))).toBe(false)
    expect(after('| ‸a‸ |\n| - |', toggleMark('bold'))).toBe('| **a** |\n| - |')
    expect(after('**‸a‸**', toggleMark('bold'))).toBe('a')
    expect(toggleMark('bold')(start('```\n‸a‸\n```'))).toBe(false)
  })

  test('lists', () => {
    expect(after('‸a\n\nb‸', toggleList(false))).toBe('- a\n- b')
    expect(after('- a‸', toggleList(true))).toBe('1. a')
    expect(after('- a‸\n- b', toggleList(false))).toBe('a\n\n- b')
    expect(after('1. a\n2. b‸', indent)).toBe('1. a\n   1. b')
    expect(indent(start('- a‸\n- b'))).toBe(false)
    expect(after('- a\n  - b‸', outdent)).toBe('- a\n- b')
    expect(outdent(start('a‸'))).toBe(false)
  })

  test('neighboring lists of one kind become one', () => {
    expect(after('- a\n\nb‸\n\n- c', toggleList(false))).toBe('- a\n- b\n- c')
    const state = run(start('- a\n\nb‸\n\n- c'), removeElement)
    expect(state.doc.firstChild!.childCount).toBe(2)
  })

  test('wrapping', () => {
    expect(after('a‸', wrapIn('quote'))).toBe('> a')
    expect(after('‸a\n\nb‸', wrapIn('box'))).toBe(':::box\na\n\nb\n:::')
    expect(after('a‸', wrapIn('collapsible'))).toBe(':::collapsible{title="Title"}\na\n:::')
  })
})

describe('settings', () => {
  const change = (markup: string, type: string, settings: Settings) => {
    const state = start(markup)
    return result(run(state, changeSettings(find(state, type), settings)))
  }
  test('valid values are kept and defaults are left out', () => {
    expect(change(':::box{color="red"}\na\n:::', 'box', { width: '40%', color: '' })).toBe(':::box{width="40%"}\na\n:::')
    expect(change(':::box{border="thin"}\na\n:::', 'box', { border: 'none' })).toBe(':::box\na\n:::')
  })
  test('other values are refused', () => {
    const state = start(':::box\na\n:::')
    for (const settings of [{ width: '900%' }, { nothing: 'a' }, { color: 'javascript' }, { constructor: 'a' }] as unknown as Settings[]) {
      expect(changeSettings(0, settings)(state), JSON.stringify(settings)).toBe(false)
    }
    expect(changeSettings(find(start('::::tabs\n:::tab{title="a"}\n:::\n::::'), 'tab'), { title: '' })(start('::::tabs\n:::tab{title="a"}\n:::\n::::'))).toBe(false)
  })
  test('a selected element stays selected', () => {
    const state = select(start(':::box\na\n:::'), 'box')
    expect(selected(run(state, changeSettings(0, { color: 'red' })))?.attrs.settings).toEqual({ color: 'red' })
  })
})

describe('moving', () => {
  test('past neighbors', () => {
    expect(after('a‸\n\nb\n\nc', moveElement('down'))).toBe('b\n\na\n\nc')
    const state = run(start('a\n\nb‸x\n\nc'), moveElement('up'))
    expect(result(state)).toBe('bx\n\na\n\nc')
    expect(state.selection.$from.parentOffset).toBe(1)
    expect(moveElement('up')(start('a‸\n\nb'))).toBe(false)
    expect(moveElement('down')(start('a\n\nb‸'))).toBe(false)
  })
  test('out of a container in both directions', () => {
    const markup = 'a\n\n::::columns\n:::column\nb\n:::\n\n:::column\nc‸\n:::\n::::\n\nd'
    expect(after(markup, moveElement('up'))).toBe('a\n\nc\n\n::::columns\n:::column\nb\n:::\n\n:::column\n:::\n::::\n\nd')
    expect(after(markup, moveElement('down'))).toBe('a\n\n::::columns\n:::column\nb\n:::\n\n:::column\n:::\n::::\n\nc\n\nd')
  })
  test('parts stay in their parent', () => {
    const tabs = '::::tabs\n:::tab{title="a"}\nx\n:::\n\n:::tab{title="b"}\ny\n:::\n::::'
    expect(moveElement('up')(select(start(tabs), 'tab'))).toBe(false)
    expect(result(run(select(start(tabs), 'tab'), moveElement('down')))).toBe('::::tabs\n:::tab{title="b"}\ny\n:::\n\n:::tab{title="a"}\nx\n:::\n::::')
    expect(after('- a\n- b‸', moveElement('up'))).toBe('- b\n- a')
    expect(moveElement('down')(start('- a\n- b‸'))).toBe(false)
  })
})

describe('removing and copying', () => {
  test('the last part takes its parent along', () => {
    const state = select(start('a\n\n::::columns\n:::column\nb\n:::\n::::'), 'column')
    expect(result(run(state, removeElement))).toBe('a')
    expect(after('a‸', removeElement)).toBe('')
    expect(after(':::box\na‸\n:::', removeElement)).toBe(':::box\n:::')
    expect(after('- a\n- b‸', removeElement)).toBe('- a')
  })
  test('a copy follows and is selected', () => {
    const state = run(select(start(':::box{color="red"}\na\n:::\n\nb'), 'box'), duplicateElement)
    expect(result(state)).toBe(':::box{color="red"}\na\n:::\n\n:::box{color="red"}\na\n:::\n\nb')
    expect(state.selection.from).toBe(5)
  })
  test('another part', () => {
    const tabs = start('::::tabs\n:::tab{title="Title"}\nx‸\n:::\n\n:::tab{title="Title 2"}\ny\n:::\n::::')
    expect(result(run(tabs, addChild(0)))).toBe('::::tabs\n:::tab{title="Title"}\nx\n:::\n\n:::tab{title="Title 3"}\n:::\n\n:::tab{title="Title 2"}\ny\n:::\n::::')
    const gallery = start(markupOf({ version: 1, children: [{ type: 'gallery', children: [{ type: 'image', settings: { file: 'a.png' } }] }] }))
    // An image has to be chosen first.
    expect(addChild(0)(gallery)).toBe(false)
  })
})

test('selecting what is around, step by step', () => {
  let state = start('::::columns\n:::column\na‸\n:::\n::::')
  const steps: (string | undefined)[] = []
  while (selectAround(state)) {
    state = run(state, selectAround)
    steps.push(selected(state)?.type.name)
  }
  expect(steps).toEqual(['paragraph', 'column', 'columns'])
  expect(elementsAround(state)).toEqual([{ type: 'columns', position: 0 }])
})

test('nothing can be nested deeper than a page allows', () => {
  let state = start('a‸')
  let depth = 1
  while (wrapIn('box')(state)) {
    state = run(state, wrapIn('box'))
    expect(++depth).toBeLessThanOrEqual(LIMITS.depth)
  }
  expect(depth).toBe(LIMITS.depth)
  expect(insertElement('box')(state)).toBe(false)
  expect(insertElement('divider')(state)).toBe(true)
})

const nothing: Command = () => false
const setting = fc.constantFrom<Settings>({ color: 'red' }, { width: '40%' }, { title: 'T' }, { title: '' }, { level: 4 }, { ordered: true }, { border: 'thick' })
const commands: fc.Arbitrary<(state: EditorState) => Command> = fc.oneof(
  fc.constantFrom('box', 'columns', 'tabs', 'table', 'list', 'collapsible', 'divider', 'footnote', 'quote', 'code', 'break', 'heading', 'toc').map((type) => () => insertElement(type)),
  fc.constantFrom<Command>(
    moveElement('up'), moveElement('down'), removeElement, duplicateElement, selectAround, indent, outdent, toggleList(true), toggleList(false), toggleMark('bold'), toggleMark('code'),
    wrapIn('box'), wrapIn('quote'), wrapIn('collapsible'), setBlock('heading'), setBlock('code'), setBlock('paragraph'),
  ).map((command) => () => command),
  fc.tuple(setting, fc.nat()).map(([settings, choice]) => (state: EditorState) => {
    const around = elementsAround(state)
    return around.length > 0 ? changeSettings(around[choice % around.length]!.position, settings) : nothing
  }),
  fc.nat().map((choice) => (state: EditorState) => {
    const around = elementsAround(state)
    return around.length > 0 ? addChild(around[choice % around.length]!.position) : nothing
  }),
)
/** Moves the cursor, or selects something, or a part of the page. */
const jump = (doc: Node, from: number, to: number) => {
  const place = Selection.near(doc.resolve(from % doc.content.size))
  if (to % 3 > 0) return place
  return TextSelection.between(place.$from, doc.resolve(to % doc.content.size))
}

function problems(state: EditorState): string[] {
  const checked = validateDocument(fromEditor(state.doc).document, coreRegistry)
  return checked.ok ? [] : checked.problems.map(({ message }) => `${message} ${state.doc}`)
}

test('any sequence of commands gives a valid page and can be undone', async () => {
  const step = fc.record({ command: commands, from: fc.nat(), to: fc.nat() })
  await fc.assert(fc.property(arbitraryDocument(coreRegistry), fc.array(step, { minLength: 5, maxLength: 20 }), (document, steps) => {
    const first = toEditor(document, schema)
    let state = EditorState.create({ doc: first, plugins: [history(), keepShape()] })
    for (const { command, from, to } of steps) {
      state = state.apply(state.tr.setSelection(jump(state.doc, from, to)))
      command(state)(state, (tr) => { state = state.apply(tr) })
      state.doc.check()
      expect(problems(state)).toEqual([])
    }
    while (undo(state)) undo(state, (tr) => { state = state.apply(tr) })
    expect(state.doc.eq(first)).toBe(true)
  }), { numRuns: Number(process.env.RUNS ?? 300) })
})
