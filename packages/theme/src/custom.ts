/// <reference path="./css-tree.d.ts" />
import { type Atrule, type Block, type CssNode, List, type Raw, type Rule, type Selector, type SelectorList } from 'css-tree'
import generate from 'css-tree/generator'
import parse from 'css-tree/parser'
import { tokenize, tokenTypes as T } from 'css-tree/tokenizer'
import walk from 'css-tree/walker'
import { address } from './css.ts'
import { FONTS, type Font, type FontName } from './fonts.ts'
import { isFileName } from './settings.ts'

/** How much CSS a theme can have, in bytes. */
export const MOST_CSS = 100_000
const MOST_DEPTH = 24
const MOST_PROBLEMS = 100
/** Each mistake takes the parser a while. */
const MOST_MISTAKES = 1000
const MOST_MATCHES = 10_000

/** A place in CSS that names an image. */
export interface ImagePlace {
  name: string
  start: number
  end: number
}

export interface CssProblem {
  line: number
  column: number
  message: string
}

export interface CompiledCss {
  /** Without the lines and rules that have a problem. */
  css: string
  problems: CssProblem[]
  /** The images of the wiki that it names. */
  images: string[]
  /** The built-in fonts that it names. */
  fonts: FontName[]
  /** The custom properties it sets, each with its first line. */
  sets: { property: string; line: number }[]
}

/** A rule the way it was written, for those who want to say more about it. */
export interface CssRule {
  /** Empty for a step of an animation. */
  selector: string
  /** The selector together with those of the rules around it. Empty if that gets too long. */
  matches: string
  /** Every condition of an `@media` around it. */
  media: string[]
  line: number
  column: number
  declarations: { property: string; value: string; line: number; column: number }[]
}

const UNREADABLE = 'This cannot be read.'
const FILES = 'CSS cannot load files from elsewhere. Write the rules here, and choose one of the built-in fonts.'
const IMAGE = 'Use the name of an image of this wiki, such as url(banner.png).'
const CONDITIONS = ['media', 'container', 'supports', 'starting-style']
const FETCHING = ['src', 'url', 'element', '-moz-element', 'paint', 'image', 'expression']
const IMAGE_SETS = ['image-set', '-webkit-image-set']
const PROPERTY = /^-?[a-z][a-z0-9-]*$/i
const CUSTOM = /^--[\w\u0080-\u{10ffff}-]+$/u

/** CSS the way it is stored: with the line ends of this system, and without characters that cannot be stored. */
export const tidyCss = (text: string): string => (text.trim() === '' ? '' : text.replace(/\r\n?/g, '\n').replaceAll('\0', '\ufffd').toWellFormed())

/** Whether CSS is longer than a theme, or something else, can have. */
export const isTooLong = (text: string, most = MOST_CSS): boolean => text.length > most || new TextEncoder().encode(text).length > most
export const TOO_LONG = `This is too long. CSS can have ${MOST_CSS / 1000} KB.`

/** What something in the source is refused for. */
class Refusal extends Error {
  node: CssNode | undefined
  constructor(message: string, node?: CssNode) {
    super(message)
    this.node = node
  }
}

const fontNames = new Map(Object.entries(FONTS as Record<string, Font>).filter(([, { source }]) => source).map(([name, { label }]) => [label.toLowerCase(), { name: name as FontName, family: `WS ${label}` }]))

const MOST_WORDS = Math.max(...[...fontNames.keys()].map((name) => name.split(' ').length))

/** Looks at brackets, quotes and comments, which decide what belongs together. Returns where each problem is. */
function readTokens(source: string): { problems: { offset: number; message: string }[]; tooDeep: boolean } {
  const problems: { offset: number; message: string }[] = []
  const open: { offset: number; closes: number }[] = []
  let deepest = 0
  const closing = new Map([[T.Function, T.RightParenthesis], [T.LeftParenthesis, T.RightParenthesis], [T.LeftSquareBracket, T.RightSquareBracket], [T.LeftCurlyBracket, T.RightCurlyBracket]])
  tokenize(source, (type, start, end) => {
    const closes = closing.get(type)
    if (closes !== undefined) {
      open.push({ offset: start, closes })
      deepest = Math.max(deepest, open.length)
    } else if (type === T.RightParenthesis || type === T.RightSquareBracket || type === T.RightCurlyBracket) {
      if (open.at(-1)?.closes === type) open.pop()
      else if (type === T.RightCurlyBracket && !open.some((one) => one.closes === type)) problems.push({ offset: start, message: 'There is no { that this } could close.' })
      else if (type === T.RightCurlyBracket) {
        // A brace also ends what was left open inside of it.
        while (open.at(-1)!.closes !== type) problems.push({ offset: open.pop()!.offset, message: 'This bracket is never closed.' })
        open.pop()
      } else problems.push({ offset: start, message: UNREADABLE })
    } else if (type === T.Comment && (end - start < 4 || !source.endsWith('*/', end))) problems.push({ offset: start, message: 'This comment is never closed.' })
    else if (type === T.BadString || (type === T.String && (end - start < 2 || source[end - 1] !== source[start]))) problems.push({ offset: start, message: 'This text in quotes has no end.' })
    else if (type === T.BadUrl || (type === T.Url && source[end - 1] !== ')') || type === T.CDO || type === T.CDC) problems.push({ offset: start, message: UNREADABLE })
  })
  for (const { offset, closes } of open) problems.push({ offset, message: closes === T.RightCurlyBracket ? 'This { is never closed.' : 'This bracket is never closed.' })
  return { problems, tooDeep: deepest > MOST_DEPTH }
}

/** Where the rules count. */
export interface CssPlace {
  /** The class of the only frame to change, such as that of a preview. */
  frame?: string
  /** The class of the boxes to change, for the CSS of an own element. */
  within?: string
}

/**
 * Turns the CSS that someone wrote for a theme into what browsers get. Every rule only counts inside the frame around
 * the area of a wiki, and nothing in it can fetch something from elsewhere. The result is written from what the parser
 * understood, so nothing that it skipped gets through. `rules` receives every rule that is not refused. Never throws.
 */
export function compileCss(text: string, { frame, within: box }: CssPlace = {}, rules?: CssRule[], places?: ImagePlace[]): CompiledCss {
  const result: CompiledCss = { css: '', problems: [], images: [], fonts: [], sets: [] }
  if (isTooLong(text)) return { ...result, problems: [{ line: 1, column: 1, message: TOO_LONG }] }
  const source = text.replace(/\r\n?|\f/g, '\n')
  const starts = [0]
  for (let at = source.indexOf('\n'); at >= 0; at = source.indexOf('\n', at + 1)) starts.push(at + 1)
  const place = (offset: number) => {
    let [low, high] = [0, starts.length - 1]
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (starts[middle]! <= offset) low = middle
      else high = middle - 1
    }
    return { line: low + 1, column: offset - starts[low]! + 1 }
  }

  const found: { offset: number; message: string }[] = []
  const finish = (css: string): CompiledCss => {
    const problems = found.sort((a, b) => a.offset - b.offset).slice(0, MOST_PROBLEMS).map(({ offset, message }) => ({ ...place(offset), message }))
    return { ...result, css, problems }
  }
  const control = /[\0-\x08\x0b\x0e-\x1f\x7f]/.exec(source)
  if (control) {
    found.push({ offset: control.index, message: 'There is a character here that cannot be seen. Remove it.' })
    return finish('')
  }
  const tokens = readTokens(source)
  if (tokens.tooDeep) {
    found.push({ offset: 0, message: 'There are too many brackets inside each other.' })
    return finish('')
  }
  found.push(...tokens.problems)

  /** Where the parser gave up, by the text it left unread. */
  const unread = new Map<CssNode, number>()
  let tree: CssNode
  try {
    tree = parse(source, { positions: true, parseCustomProperty: true, onParseError: ({ offset }: { offset: number }, node: CssNode) => {
      if (unread.set(node, offset).size > MOST_MISTAKES) throw new Refusal('There are too many mistakes to go on.')
    } } as never) as CssNode
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    found.push({ offset: 0, message: error.message })
    return finish('')
  }
  if (tree.type !== 'StyleSheet') return finish('')

  // The visual editor shows own elements with their CSS, but not the CSS of the theme, which could get in the way of writing.
  const root = `${box && !frame ? ':is(.ws-frame, .ws-stage)' : `.ws-frame${frame ? `.${frame}` : ''}`}${box ? ` .${box}` : ''}`
  const seen = { images: new Set<string>(), fonts: new Set<FontName>(), sets: new Map<string, number>() }
  const startOf = (node: CssNode) => node.loc?.start.offset ?? 0
  let current: CssRule | null = null
  const media: string[] = []
  /** Puts the rule around it in place of each `&`. */
  function whole(selectors: string, around: CssRule | null): string {
    if (!around) return selectors
    if (around.matches === '') return ''
    const text = selectors.replace(/"(?:[^"\\]|\\.)*"|&/g, (found) => (found === '&' ? `:is(${around.matches})` : found))
    return text.length > MOST_MATCHES ? '' : text
  }
  /** Runs what reads the inside of a rule. */
  function within(rule: CssNode, selector: string, selectors: string, run: () => string): string {
    if (!rules) return run()
    const before = current
    current = { selector, matches: whole(selectors, before), media: [...media], ...place(startOf(rule)), declarations: [] }
    rules.push(current)
    try {
      return run()
    } finally {
      current = before
    }
  }
  const note = (node: CssNode, message: string) => { found.push({ offset: startOf(node), message }) }
  /** Runs one step. If that is refused, it leaves something out and notes why. */
  function attempt(node: CssNode, run: () => string): string {
    try {
      return run()
    } catch (error) {
      if (!(error instanceof Refusal)) throw error
      note(error.node ?? node, error.message)
      return ''
    }
  }

  /** Refuses what the parser left as it was, except for the plain names some selectors have in brackets. */
  function refuseRaw(node: CssNode, { names = false } = {}): void {
    walk(node, (part: CssNode) => {
      if (part.type !== 'Raw' || part.value.trim() === '') return
      if (!names || unread.has(part) || !/^[\w\s*.-]+$/.test(part.value)) throw new Refusal(UNREADABLE)
    })
  }

  function imageUrl(name: string): string {
    if (!isFileName(name) || /^[#?]|^[a-z][\w+.-]*:/i.test(name)) throw new Refusal(IMAGE)
    seen.images.add(name)
    return address(name)
  }

  /** Checks a value and writes names of images and fonts the way browsers need them. */
  function readValue(value: CssNode, property: string): string {
    refuseRaw(value)
    walk(value, (node: CssNode) => {
      const name = node.type === 'Identifier' || node.type === 'Function' ? node.name : node.type === 'Dimension' ? node.unit : node.type === 'Hash' ? node.value : ''
      if (name.includes('\\') || node.type === 'UnicodeRange') throw new Refusal('Write this without a backslash.')
      if (node.type !== 'Function') return
      const called = name.toLowerCase()
      if (FETCHING.includes(called)) throw new Refusal(called === 'url' ? IMAGE : `CSS here cannot use ${name}().`)
      if (IMAGE_SETS.includes(called)) {
        node.children.forEach((child, item) => {
          if (child.type === 'String') node.children.replace(item, List.prototype.createItem({ type: 'Url', value: child.value, loc: child.loc } as CssNode))
          else if (child.type === 'Function' && child.name.toLowerCase() !== 'type' && !child.name.toLowerCase().endsWith('-gradient')) throw new Refusal('Write the names of images directly into image-set().')
          else if (child.type === 'Identifier') throw new Refusal('Write the names of images directly into image-set().')
        })
      }
    })
    if (property === 'font' || property === 'font-family' || property.startsWith('--')) readFonts(value, property)
    const urls: string[] = []
    walk(value, (node: CssNode) => {
      if (node.type !== 'Url') return
      urls.push(imageUrl(node.value))
      places?.push({ name: node.value, start: startOf(node), end: node.loc!.end.offset })
      node.value = `ws-${urls.length - 1}`
    })
    // The generator would write addresses without quotes, which not every name survives.
    return generate(value).replace(/url\(ws-(\d+)\)/g, (_, index) => urls[Number(index)]!)
  }

  function readFonts(value: CssNode, property: string): void {
    const use = ({ name, family }: { name: FontName; family: string }) => {
      seen.fonts.add(name)
      return { type: 'String', value: family } as CssNode
    }
    walk(value, (node: CssNode) => {
      if (node.type === 'String') {
        const font = fontNames.get(node.value.toLowerCase()) ?? fontNames.get(node.value.replace(/^ws /i, '').toLowerCase())
        if (font) node.value = (use(font) as { value: string }).value
      }
      if (node.type !== 'Value' || property.startsWith('--')) return
      // Names without quotes are several words in a row. In `font` they can follow other words.
      const children = node.children.toArray()
      for (let start = 0; start < children.length; start++) {
        let end = start
        while (children[end]?.type === 'Identifier') end++
        for (let from = Math.max(start, end - MOST_WORDS); from < end; from++) {
          const font = fontNames.get(children.slice(from, end).map((word) => (word as { name: string }).name).join(' ').toLowerCase())
          if (!font) continue
          children.splice(from, end - from, use(font))
          end = from
        }
        start = Math.max(start, end)
      }
      node.children = new List<CssNode>().fromArray(children)
    })
  }

  function readSelectors(rule: Rule, inside: boolean): string {
    const { prelude } = rule
    if (prelude.type !== 'SelectorList') throw new Refusal(UNREADABLE, prelude)
    refuseRaw(prelude, { names: true })
    return (prelude as SelectorList).children.toArray().map((node) => {
      const selector = node as Selector
      const leading = selector.children.first?.type === 'Combinator'
      if (!inside) {
        // Something next to the frame is outside of it.
        if (leading) throw new Refusal('Start with the part that this rule is about.')
        return `:is(${root},#ws-css) ${generate(selector)}`
      }
      // What starts at the parent stays inside the frame, because the parent is.
      if (selector.children.first?.type === 'NestingSelector') return generate(selector)
      let parent = false
      walk(selector, (part: CssNode) => { if (part.type === 'NestingSelector') parent = true })
      return leading ? `&${generate(selector)}` : parent ? `:where(${root}) ${generate(selector)}` : `& ${generate(selector)}`
    }).join(',')
  }

  function readDeclaration(node: CssNode & { type: 'Declaration' }): string {
    const { property, value, important } = node
    const name = property.toLowerCase()
    const custom = property.startsWith('--')
    if (!(custom ? CUSTOM : PROPERTY).test(property)) throw new Refusal(UNREADABLE)
    if (name === 'forced-color-adjust') throw new Refusal('Readers who need high contrast choose their own colors. Remove this line.')
    if (typeof important === 'string') throw new Refusal(UNREADABLE)
    const text = readValue(value, custom ? property : name)
    if (custom && !seen.sets.has(property)) seen.sets.set(property, place(startOf(node)).line)
    current?.declarations.push({ property: custom ? property : name, value: text, ...place(startOf(node)) })
    return `${custom ? property : name}:${text}${important ? '!important' : ''}`
  }

  /** What is between the braces of a rule, or of a condition inside of one. */
  function readBody(block: Block): string {
    const parts: string[] = []
    block.children.forEach((node) => {
      if (node.type === 'Declaration') {
        const text = attempt(node, () => readDeclaration(node))
        // A declaration after a rule needs nothing in between, one after another a semicolon.
        if (text) parts.push(parts.length > 0 && !parts.at(-1)!.endsWith('}') ? `;${text}` : text)
      } else if (node.type === 'Comment') return
      else if (node.type === 'Raw') {
        const text = node.value.replace(/^[;\s]+/, '')
        if (text !== '') found.push({ offset: startOf(node) + node.value.length - text.length, message: text.includes('{') ? 'Start nested rules with &, such as “& b”.' : UNREADABLE })
      } else {
        const text = node.type === 'Rule' ? readRule(node, true) : node.type === 'Atrule' ? readAtrule(node, true) : ''
        if (text) parts.push(parts.length > 0 && !parts.at(-1)!.endsWith('}') ? `;${text}` : text)
      }
    })
    return parts.join('')
  }

  const readRule = (rule: Rule, inside: boolean): string => attempt(rule, () => {
    const selectors = readSelectors(rule, inside)
    return `${selectors}{${within(rule, generate(rule.prelude), selectors, () => readBody(rule.block))}}`
  })

  const readKeyframes = ({ prelude, block }: Atrule): string => {
    const name = prelude ? generate(prelude) : ''
    const plain = name.replace(/^["']|["']$/g, '')
    if (!/^-?[a-z_][\w-]*$/i.test(plain) || !block) throw new Refusal(UNREADABLE)
    if (/^ws-/i.test(plain)) throw new Refusal('Names that start with ws- belong to WikiStead. Call the animation something else.')
    return `@keyframes ${name}{${block.children.toArray().map((step) => attempt(step, () => {
      if (step.type === 'Comment') return ''
      const when = step.type === 'Rule' && step.prelude.type === 'SelectorList' ? generate(step.prelude).toLowerCase() : ''
      if (step.type !== 'Rule' || !/^(from|to|\d*\.?\d+%)(,(from|to|\d*\.?\d+%))*$/.test(when)) throw new Refusal(UNREADABLE)
      return `${when}{${within(step, '', '', () => step.block.children.toArray().map((node) => attempt(node, () => {
        if (node.type === 'Comment' || (node.type === 'Raw' && /^[;\s]*$/.test(node.value))) return ''
        if (node.type !== 'Declaration') throw new Refusal(UNREADABLE)
        return readDeclaration(node)
      })).filter(Boolean).join(';'))}}`
    })).join('')}}`
  }

  const readAtrule = (rule: Atrule, inside: boolean): string => attempt(rule, () => {
    const name = rule.name.toLowerCase()
    if (!/^[a-z-]+$/.test(name)) throw new Refusal(UNREADABLE)
    if (name === 'import' || name === 'font-face') throw new Refusal(FILES)
    if (name === 'keyframes' || name === '-webkit-keyframes') {
      if (inside) throw new Refusal('Write @keyframes outside of other rules.')
      return readKeyframes(rule)
    }
    if (!CONDITIONS.includes(name)) throw new Refusal(`CSS here cannot use @${name}.`)
    if (!rule.block || (name === 'starting-style') !== (rule.prelude === null)) throw new Refusal(UNREADABLE)
    if (rule.prelude) refuseRaw(rule.prelude)
    const condition = rule.prelude ? generate(rule.prelude) : ''
    if (condition.includes('\\')) throw new Refusal('Write this without a backslash.')
    if (name === 'media') media.push(condition)
    const text = inside ? readBody(rule.block) : readList(rule.block.children as unknown as List<CssNode>).join('')
    if (name === 'media') media.pop()
    return `@${name}${condition && ` ${condition}`}{${text}}`
  })

  function readList(nodes: List<CssNode>): string[] {
    return nodes.toArray().map((node) => {
      // Brackets that do not match make it uncertain what belongs to what.
      const { start, end } = node.loc!
      if (tokens.problems.some(({ offset }) => offset >= start.offset && offset < end.offset)) return ''
      if (node.type === 'Comment') return ''
      if (node.type === 'Rule') return readRule(node, false)
      if (node.type === 'Atrule') return readAtrule(node, false)
      if (!(node.type === 'Raw' && (node as Raw).value.trim() === '')) note(node, UNREADABLE)
      return ''
    }).filter(Boolean)
  }

  const css = readList(tree.children).map((rule) => `${rule}\n`).join('')
  Object.assign(result, { images: [...seen.images], fonts: [...seen.fonts], sets: [...seen.sets].map(([property, line]) => ({ property, line })) })
  return finish(css)
}

/** Finds every image that CSS names, in the order of the text. Lines have to end with a single character, as `tidyCss` leaves them. */
export function findImages(css: string): ImagePlace[] {
  const places: ImagePlace[] = []
  compileCss(css, undefined, undefined, places)
  return places.sort((a, b) => a.start - b.start)
}

/** Puts other names in the places that `findImages` found. `nameOf` gives the new name, or nothing to leave one as it is. */
export function renameImages(css: string, places: ImagePlace[], nameOf: (name: string) => string | undefined): string {
  let text = ''
  let end = 0
  for (const place of places) {
    const name = nameOf(place.name)
    if (name === undefined) continue
    const alone = /^["']/.test(css.slice(place.start, place.end))
    text += css.slice(end, place.start) + (alone ? JSON.stringify(name) : `url(${JSON.stringify(name)})`)
    end = place.end
  }
  return text + css.slice(end)
}
