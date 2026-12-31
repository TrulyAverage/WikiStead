import { coreRegistry, type ElementDeclaration, type ElementNode, type PageNode, type Settings } from '@wikistead/document'
import { serializeMarkup } from '@wikistead/markup'

const paragraph = (text: string): ElementNode => ({ type: 'paragraph', children: [{ type: 'text', text }] })

/** An example of an element, with its most useful settings filled in. */
function sample({ type, content, settings: declared }: ElementDeclaration, number = 1): ElementNode {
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
  else if (content !== 'none') children = [1, 2].map((number) => sample(coreRegistry.get(content.only[0]!)!, number))
  return { type, ...(Object.keys(settings).length > 0 ? { settings } : {}), ...(children ? { children } : {}) }
}

/** The text that shows an image on a page. */
export const imageMarkup = (file: string, alt: string) =>
  serializeMarkup({ version: 1, children: [{ type: 'image', settings: { file, ...(alt ? { alt } : {}) } }] }, coreRegistry).trim()

/** Elements with a button of their own in the toolbar. */
const ELSEWHERE = ['paragraph', 'heading', 'list', 'image', 'break']

/** Elements to choose from, as text to insert. */
export const ELEMENTS = coreRegistry.all()
  .filter(({ type, placement }) => placement !== 'child' && !ELSEWHERE.includes(type))
  .map((declaration) => {
    const inline = declaration.placement === 'inline'
    const node = sample(declaration)
    const markup = serializeMarkup({ version: 1, children: [inline ? { type: 'paragraph', children: [node] } : node] }, coreRegistry).trim()
    return { type: declaration.type, label: declaration.label, group: declaration.group, inline, markup }
  })
  // Boxes and columns are what people look for here. Plain text elements come last.
  .sort((a, b) => Number(a.group === 'text') - Number(b.group === 'text'))
