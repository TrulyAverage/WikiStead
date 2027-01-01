<script lang="ts">
  import { suggestPageName } from '@wikistead/core/page-names'
  import { checkHref } from '@wikistead/document'
  import { headingsOf, linkAt, removeLink, setLink } from '@wikistead/editor'
  import type { VisualEditor } from '@wikistead/editor/visual'
  import type { Writing } from './writing.svelte.ts'

  /** Asks where a link should lead, and shows where the link at the cursor leads. */
  let { writing }: { writing: Writing } = $props()

  type View = VisualEditor['view']
  interface Option { name: string; detail: string; href: string; text: string }

  const id = $props.id()
  let dialog: HTMLDialogElement
  let view: View | null = $state.raw(null)
  let changing = $state(false)
  let text = $state('')
  let wrong = $state('')
  let pages: { title: string; address: string }[] = $state.raw([])
  let headings: ReturnType<typeof headingsOf> = $state.raw([])
  let active = $state(0)

  export function open(within: View = writing.visual!.view): void {
    view = within
    const link = linkAt(within.state)
    changing = link !== null
    text = link ? readable(link.href) : ''
    headings = headingsOf(writing.visual!.view.state.doc)
    pages = []
    wrong = ''
    active = 0
    dialog.showModal()
  }

  /** Addresses contain signs such as %E6, which nobody can read. */
  function readable(href: string): string {
    try {
      const plain = decodeURI(href)
      return /[\s\\]/.test(plain) ? href : plain
    } catch {
      return href
    }
  }

  /** Turns what someone typed into an address, or null if it is a name to look for. */
  function addressOf(typed: string): string | null {
    if (/^(https?:|mailto:|\/|#)/i.test(typed)) return typed
    if (/^[^\s@/]+@[^\s@/]+\.[^\s@/]+$/.test(typed)) return `mailto:${typed}`
    if (/^[\p{L}\p{N}-]+(\.[\p{L}\p{N}-]+)*\.\p{L}{2,}(:\d+)?([/?#]\S*)?$/u.test(typed)) return `https://${typed}`
    if (/^[a-z][a-z0-9+.-]*:\S/i.test(typed) && !/^[^:]+:[\p{L}\p{N}_-]*$/u.test(typed)) return typed
    return null
  }

  const typed = $derived(text.trim())
  const address = $derived(addressOf(typed))
  const options: Option[] = $derived.by(() => {
    if (typed.startsWith('#')) {
      const part = typed.slice(1).toLowerCase()
      return headings.filter(({ text, slug }) => text.trim() !== '' && (text.toLowerCase().includes(part) || slug.includes(part)))
        .slice(0, 10).map(({ text, slug }) => ({ name: text, detail: 'On this page', href: `#${slug}`, text }))
    }
    const found = pages.map(({ title, address }): Option => ({ name: title, detail: `/${address}`, href: `/${address}`, text: title }))
    if (address !== null || typed === '') return found
    const [category, name] = /^[^:]+:.+/.test(typed) ? [`${suggestPageName(typed.split(':')[0]!)}:`, typed.slice(typed.indexOf(':') + 1)] : ['', typed]
    const fresh = category + suggestPageName(name)
    if (found.some(({ href, name }) => href === `/${fresh}` || name.toLowerCase() === typed.toLowerCase())) return found
    return [...found, { name: `Link to a new page called ${name}`, detail: `/${fresh}`, href: `/${fresh}`, text: name }]
  })

  let waiting: ReturnType<typeof setTimeout> | undefined
  let asked = 0
  function changed(): void {
    wrong = ''
    active = 0
    clearTimeout(waiting)
    const number = ++asked
    const wanted = typed.replace(/^\//, '')
    if (wanted === '' || typed.startsWith('#') || /^(https?|mailto):/i.test(typed)) {
      pages = []
      return
    }
    waiting = setTimeout(async () => {
      try {
        const response = await fetch(`/-/pages/suggest?text=${encodeURIComponent(wanted)}`)
        if (response.ok && number === asked) pages = (await response.json() as { pages: typeof pages }).pages
      } catch {
        // Without suggestions an address can still be typed.
      }
    }, 150)
  }

  /** What Enter does: an address that was typed counts as it is, a name stands for the marked suggestion. */
  function use(option: Option | undefined = undefined): void {
    const chosen = option ?? (address === null ? options[active] : undefined)
    const href = chosen?.href ?? address
    if (!href) {
      wrong = 'Write the name of a page or a web address.'
      return
    }
    // An address in another script counts as typed. Spaces and the like are refused.
    const problem = checkHref(href)
    if (problem) {
      wrong = problem
      return
    }
    apply(setLink(href, chosen?.text ?? headings.find(({ slug }) => `#${slug}` === href)?.text ?? href.replace(/^(\/|#|mailto:)/, '')))
  }
  function apply(command: ReturnType<typeof setLink>): void {
    dialog.close()
    command(view!.state, view!.dispatch)
    view!.focus()
  }

  function keys(event: KeyboardEvent): void {
    if (event.isComposing) return
    if (event.key === 'Enter') use(moved ? options[active] : undefined)
    else if (options.length > 0 && event.key === 'ArrowDown') active = moved || address === null ? (active + 1) % options.length : 0
    else if (options.length > 0 && event.key === 'ArrowUp') active = (active - 1 + options.length) % options.length
    else return
    if (event.key !== 'Enter') moved = true
    event.preventDefault()
  }
  /** Whether someone went into the list with the arrow keys. */
  let moved = $state(false)
  const marked = $derived(options.length > 0 && (moved || address === null))

  let anchor: HTMLElement | null = $state.raw(null)
  /** The link with the cursor in it. */
  const here = $derived.by(() => {
    if (!anchor || writing.version < 0 || !writing.visual) return null
    const { view } = writing.visual
    const link = view.state.selection.empty ? linkAt(view.state) : null
    if (!link) return null
    const { left, bottom } = view.coordsAtPos(link.from, 1)
    const box = anchor.parentElement!.getBoundingClientRect()
    return { href: link.href, left: Math.max(4, Math.min(left - box.left, box.width - 270)), top: bottom - box.top + 6 }
  })
</script>

<span bind:this={anchor} hidden></span>
{#if here}
  <div class="here" role="group" aria-label="Link" style:left="{here.left}px" style:top="{here.top}px">
    <span>{readable(here.href)}</span>
    <button type="button" class="button link" onclick={() => open()}>Change</button>
    {#if !here.href.startsWith('#')}<a href={here.href} target="_blank" rel="noopener">Open in a new tab</a>{/if}
  </div>
{/if}

<dialog bind:this={dialog} aria-labelledby="{id}-title" onclose={() => { moved = false; view?.focus() }}>
  <h2 id="{id}-title">Link</h2>
  <label class="label" for={id}>Page or web address</label>
  <input {id} form="settings" class="input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" bind:value={text} role="combobox"
    aria-expanded={options.length > 0} aria-controls="{id}-list" aria-autocomplete="list" aria-activedescendant={marked ? `${id}-${active}` : undefined}
    aria-invalid={wrong ? 'true' : undefined} aria-describedby="{id}-help{wrong ? ` ${id}-wrong` : ''}" oninput={() => { moved = false; changed() }} onkeydown={keys}>
  {#if wrong}<p class="wrong" id="{id}-wrong" role="alert">{wrong}</p>{/if}
  <p class="help" id="{id}-help">Type a part of a title, an address, or # for the headings of this page.</p>
  <ul id="{id}-list" role="listbox" aria-label="Suggestions" hidden={options.length === 0}>
    {#each options as option, index (option.href + index)}
      <!-- svelte-ignore a11y_click_events_have_key_events (the field has the keys) -->
      <li id="{id}-{index}" role="option" aria-selected={marked && index === active} onclick={() => use(option)}><span>{option.name}</span> <span class="detail">{option.detail}</span></li>
    {/each}
  </ul>
  <div class="actions">
    <button type="button" class="button" onclick={() => use(moved ? options[active] : undefined)}>{changing ? 'Change link' : 'Add link'}</button>
    {#if changing}<button type="button" class="button quiet" onclick={() => apply(removeLink)}>Remove link</button>{/if}
    <button type="button" class="button quiet" onclick={() => dialog.close()}>Cancel</button>
  </div>
</dialog>

<style>
  .here { position: absolute; z-index: 3; display: flex; flex-wrap: wrap; gap: 2px 16px; max-width: min(24rem, calc(100% - 8px)); padding: 7px 14px; border: 2px solid var(--ink); background: var(--paper); font-size: 15px; }
  .here span { flex-basis: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--faint); }
  dialog { width: min(34rem, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 20px 24px 24px; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); }
  dialog::backdrop { background: rgb(23 52 59 / 55%); }
  h2 { margin-bottom: 14px; }
  .help { margin-top: 5px; }
  ul { max-height: 15rem; overflow-y: auto; margin: 14px 0 0; padding: 0; border: 1px solid var(--line); list-style: none; }
  ul[hidden] { display: none; }
  li { padding: 8px 12px; cursor: pointer; overflow-wrap: anywhere; }
  li + li { border-top: 1px solid var(--line); }
  li:hover { background: var(--soft); }
  li[aria-selected='true'] { background: var(--ink); color: var(--paper); }
  li:not([aria-selected='true']) .detail { color: var(--faint); }
  .detail { font-size: 15px; }
  .actions { margin-top: 20px; }
</style>
