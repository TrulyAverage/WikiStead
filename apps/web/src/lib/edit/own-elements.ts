import { coreElements, coreRegistry, createRegistry, type ElementRegistry, isOwnName, type OwnElement } from '@wikistead/document'
import type { Template } from '@wikistead/elements'

/** An element that the wiki made itself, as the editor needs it. */
export interface KnownElement extends Template {
  versionId: string
  /** Whether it has CSS. */
  css: boolean
  formerNames: string[]
}

/** What decides which elements a page can have. It can be sent to a worker. */
export interface Own {
  elements: OwnElement[]
  /** Elements by names that they had before. */
  former: OwnElement[]
  /** Names on the page that no element has any more. */
  kept: string[]
}

const facts = ({ name, label, about, fields, content }: OwnElement): OwnElement => ({ name, label, about, fields, content })

/** The names of own elements in the code of a page. */
function namesInCode(text: string): string[] {
  const names = Array.from(text.matchAll(/^[\s>]*:{2,}([a-z][a-z0-9-]*)/gm), (match) => match[1]!)
  return [...new Set(names.filter((name) => !coreRegistry.get(name)).map((name) => name.replace(/^own-/, '')))].filter(isOwnName)
}

/** `text` is the page as it was when someone opened it, which can name elements that are gone. */
export function describeOwn(elements: KnownElement[], text: string): Own {
  const former = elements.flatMap((element) => element.formerNames.map((name) => ({ ...facts(element), name })))
  const known = new Set([...elements, ...former].map(({ name }) => name))
  return { elements: elements.map(facts), former, kept: namesInCode(text).filter((name) => !known.has(name)) }
}
export const registryOf = (own: Own): ElementRegistry => createRegistry(coreElements, own)

/** Asks once, so someone who writes while an element changes keeps the one they started with. */
export async function loadElements(page: string): Promise<KnownElement[]> {
  const response = await fetch(`/-/look-up/elements${page && `?page=${encodeURIComponent(page)}`}`)
  if (!response.ok) throw new Error('The elements of this wiki could not be loaded.')
  return (await response.json() as { elements: KnownElement[] }).elements
}
