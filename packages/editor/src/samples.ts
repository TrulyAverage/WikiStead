import { type ElementDeclaration, type ElementNode, type ElementRegistry, type OwnElement, type PageNode, type Settings, typeOfOwn } from '@wikistead/document'
import { serializeMarkup } from '@wikistead/markup'

const paragraph = (text: string): ElementNode => ({ type: 'paragraph', children: [{ type: 'text', text }] })

/** An example of an element, with its most useful settings filled in. */
function sample({ type, content, settings: declared }: ElementDeclaration, registry: ElementRegistry, number = 1): ElementNode {
  const settings: Settings = {}
  for (const [name, declaration] of Object.entries(declared)) {
    if (declaration.kind === 'text' && name === 'title') settings[name] = number > 1 ? `Title ${number}` : 'Title'
    if (declaration.kind === 'text' && name === 'alt') settings[name] = 'What the image shows'
    if (declaration.kind === 'image' && declaration.required) settings[name] = 'picture.png'
    if (declaration.kind === 'color' && content === 'blocks') settings[name] = 'blue'
  }
  let children: PageNode[] | undefined
  if (content === 'blocks') children = [paragraph('Text')]
  else if (content === 'inline' || content === 'plain') children = [{ type: 'text', text: 'Text' }]
  else if (content !== 'none') children = [1, 2].map((number) => sample(registry.get(content.only[0]!)!, registry, number))
  return { type, ...(Object.keys(settings).length > 0 ? { settings } : {}), ...(children ? { children } : {}) }
}

/** Elements with a button of their own in the toolbar. */
const ELSEWHERE = ['paragraph', 'heading', 'list', 'image', 'break']

/** An own element with all of its fields, so that people see what they can fill in. */
const ownSample = ({ name, fields, content }: OwnElement): ElementNode => ({
  type: typeOfOwn(name),
  settings: Object.fromEntries(fields.map(({ name, kind, start }) => [name, kind === 'toggle' && start === '' ? 'false' : start])),
  ...(content && { children: [paragraph('Text')] }),
})

export interface Sample {
  type: string
  label: string
  /** What it is for, if the wiki made it itself. */
  about?: string
  own: boolean
  inline: boolean
  markup: string
}

/** Elements to choose from, as text to insert. */
export function elementSamples(registry: ElementRegistry): Sample[] {
  const write = (node: ElementNode) => serializeMarkup({ version: 1, children: [node] }, registry).trim()
  const builtIn = registry.all()
    .filter(({ type, placement }) => placement !== 'child' && !ELSEWHERE.includes(type))
    // Boxes and columns are what people look for here. Plain text elements come last.
    .sort((a, b) => Number(a.group === 'text') - Number(b.group === 'text'))
    .map((declaration) => {
      const inline = declaration.placement === 'inline'
      const node = sample(declaration, registry)
      return { type: declaration.type, label: declaration.label, own: false, inline, markup: write(inline ? { type: 'paragraph', children: [node] } : node) }
    })
  return [...builtIn, ...registry.own().map((element) => ({ type: typeOfOwn(element.name), label: element.label, about: element.about, own: true, inline: false, markup: write(ownSample(element)) }))]
}
