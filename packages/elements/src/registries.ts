import { coreElements, createRegistry, type ElementDeclaration, type ElementRegistry, type OwnElement } from '@wikistead/document'

/** Shows what is inside only if a field is filled in, or has one value. */
const show: ElementDeclaration = {
  type: 'show', label: 'Show when', group: 'layout', placement: 'block', content: 'blocks',
  settings: { when: { label: 'Field', kind: 'text', default: '', maxLength: 40, required: true }, is: { label: 'Value', kind: 'text', default: '', maxLength: 2000 } },
}
/** Takes the place of an own element that cannot be shown. */
const notice: ElementDeclaration = {
  type: 'notice', label: 'Notice', group: 'generated', placement: 'block', content: 'blocks',
  settings: { title: { label: 'Title', kind: 'text', default: '', maxLength: 200 }, text: { label: 'Text', kind: 'text', default: '', maxLength: 500 } },
}

/** For writing own elements. */
export const templateRegistry = (own: { elements: OwnElement[]; kept: string[] } | 'any'): ElementRegistry => createRegistry([...coreElements, show], own, { template: true })

/** For pages whose own elements are filled in. An own element on them is the frame around what it shows. */
export const shownRegistry: ElementRegistry = createRegistry([...coreElements, notice], 'any')
