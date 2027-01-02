import { elementAddress } from './theme-address.ts'

/** How many pages on the screen need each style sheet. */
const needed = new Map<string, number>()
const links = () => [...document.querySelectorAll<HTMLLinkElement>('link.element-css')]
/** The attribute, because the property has the host in front. */
const addressOf = (link: HTMLLinkElement) => link.getAttribute('href')!

/**
 * Adds the style sheets of own elements to the screen, until the function that this returns is called. They are links,
 * which come before every style sheet that a script adds, so the theme and the page still win.
 */
export function useElements(sheets: string[]): () => void {
  const wanted = sheets.map(elementAddress)
  for (const href of wanted) {
    needed.set(href, (needed.get(href) ?? 0) + 1)
    if (links().some((link) => addressOf(link) === href)) continue
    const link = document.createElement('link')
    link.className = 'element-css'
    link.rel = 'stylesheet'
    link.href = href
    document.head.insertBefore(link, document.getElementById('theme-css'))
  }
  return () => {
    for (const href of wanted) needed.set(href, needed.get(href)! - 1)
    // The next page often needs the same ones.
    setTimeout(() => { for (const link of links()) if (!needed.get(addressOf(link))) link.remove() })
  }
}

/** Fetches style sheets, so that they are there before the page that needs them. Does nothing on the server. */
export async function prepareElements(sheets: string[] = [], load: typeof fetch = fetch): Promise<void> {
  if (typeof document === 'undefined') return
  const here = links().map(addressOf)
  // Without its style sheet, the page can still be read.
  await Promise.allSettled(sheets.map(elementAddress).filter((href) => !here.includes(href)).map(async (href) => (await load(href)).text()))
}
