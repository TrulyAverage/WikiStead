/** Turns the sections of tab elements into tabs, and opens whatever hides the target of a link. */
export function enhancePage(page: HTMLElement): () => void {
  const listening = new AbortController()
  const { signal } = listening
  for (const element of page.querySelectorAll<HTMLElement>('.ws-tabs')) addTabs(element, signal)

  const reveal = () => {
    const target = location.hash.length > 1 ? document.getElementById(decodeHash(location.hash)) : null
    if (!target || !page.contains(target)) return
    if (open(target, page)) target.scrollIntoView()
  }
  reveal()
  window.addEventListener('hashchange', reveal, { signal })
  // Clicking a link whose target is already in the address changes nothing, but the target may be closed again.
  page.addEventListener('click', (event) => {
    if ((event.target as Element).closest('a[href^="#"]')) setTimeout(reveal)
  }, { signal })
  return () => listening.abort()
}

const decodeHash = (hash: string) => {
  try {
    return decodeURIComponent(hash.slice(1))
  } catch {
    return hash.slice(1)
  }
}

/** Opens closed tabs and sections around an element. */
function open(target: Element, page: Element): boolean {
  let opened = false
  for (let element: Element | null = target; element && element !== page; element = element.parentElement) {
    if (element instanceof HTMLDetailsElement && !element.open) element.open = opened = true
    if (element.classList.contains('ws-tab') && element.hasAttribute('hidden')) {
      element.dispatchEvent(new Event('beforematch'))
      opened = true
    }
  }
  return opened
}

let count = 0

function addTabs(element: HTMLElement, signal: AbortSignal): void {
  const panels = [...element.children].filter((child): child is HTMLElement => child.classList.contains('ws-tab'))
  if (panels.length === 0 || element.querySelector(':scope > .ws-tablist')) return
  const list = document.createElement('div')
  list.className = 'ws-tablist'
  list.setAttribute('role', 'tablist')
  const tabs = panels.map((panel) => {
    const id = `tab-${++count}`
    const tab = document.createElement('button')
    tab.type = 'button'
    tab.id = id
    tab.textContent = panel.querySelector(':scope > .ws-title')?.textContent ?? ''
    tab.setAttribute('role', 'tab')
    tab.setAttribute('aria-controls', `${id}-panel`)
    panel.id = `${id}-panel`
    panel.tabIndex = 0
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', id)
    return tab
  })
  const select = (index: number) => {
    for (const [position, tab] of tabs.entries()) {
      tab.setAttribute('aria-selected', String(position === index))
      tab.tabIndex = position === index ? 0 : -1
      // Searching in the browser still finds text in closed tabs, and opens them.
      if (position === index) panels[position]!.removeAttribute('hidden')
      else panels[position]!.setAttribute('hidden', 'until-found')
    }
  }
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => select(index), { signal })
    panels[index]!.addEventListener('beforematch', () => select(index), { signal })
    tab.addEventListener('keydown', (event) => {
      const last = tabs.length - 1
      const next = { ArrowRight: index === last ? 0 : index + 1, ArrowLeft: index === 0 ? last : index - 1, Home: 0, End: last }[event.key]
      if (next === undefined) return
      event.preventDefault()
      select(next)
      tabs[next]!.focus()
    }, { signal })
  }
  list.append(...tabs)
  element.prepend(list)
  select(0)
}
