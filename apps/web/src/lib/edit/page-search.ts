export interface FoundPage {
  title: string
  address: string
}

/** Looks for pages by a part of their title or address, a moment after someone stopped typing. */
export function createPageSearch(found: (pages: FoundPage[]) => void): (text: string) => void {
  let waiting: ReturnType<typeof setTimeout> | undefined
  let asked = 0
  return (text) => {
    clearTimeout(waiting)
    const number = ++asked
    if (text === '') return found([])
    waiting = setTimeout(async () => {
      try {
        const response = await fetch(`/-/pages/suggest?text=${encodeURIComponent(text)}`)
        if (response.ok && number === asked) found((await response.json() as { pages: FoundPage[] }).pages)
      } catch {
        // Without suggestions an address can still be typed.
      }
    }, 150)
  }
}
