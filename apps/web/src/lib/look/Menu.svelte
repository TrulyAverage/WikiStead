<script lang="ts">
  import type { Snippet } from 'svelte'

  /** A list that opens below its name. The children are list items. `group` marks one in the menu of a wiki, which themes can change. */
  let { label, name, group = false, children }: { label: string; name?: string; group?: boolean; children: Snippet } = $props()

  /** Closes the menu after a choice, with Escape, or when the focus or a click goes elsewhere. */
  function closing(menu: HTMLDetailsElement) {
    const list = menu.querySelector('ul')!
    /** Moves a list that would leave the screen on the right. */
    const fit = () => {
      list.style.left = '0'
      const over = list.getBoundingClientRect().right + 8 - document.documentElement.clientWidth
      if (menu.open && over > 0) list.style.left = `${-over}px`
    }
    menu.addEventListener('toggle', fit)
    window.addEventListener('resize', fit)
    const leave = (event: Event) => { if (!event.composedPath().includes(menu)) menu.open = false }
    document.addEventListener('click', leave)
    document.addEventListener('focusin', leave)
    menu.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape' || !menu.open) return
      menu.open = false
      menu.querySelector('summary')?.focus()
    })
    menu.addEventListener('click', (event) => { if ((event.target as Element).closest('li')) menu.open = false })
    return () => {
      window.removeEventListener('resize', fit)
      document.removeEventListener('click', leave)
      document.removeEventListener('focusin', leave)
    }
  }
</script>

<details class={group ? 'ws-group' : undefined} {@attach closing}>
  <summary>{label}</summary>
  <ul aria-label={name}>{@render children()}</ul>
</details>

<style>
  details { position: relative; }
  summary { cursor: pointer; text-decoration: underline; text-underline-offset: .16em; list-style: none; }
  summary::-webkit-details-marker { display: none; }
  summary::after { content: ''; display: inline-block; margin-left: 7px; border: 5px solid transparent; border-top-color: currentcolor; vertical-align: -3px; }
  ul { position: absolute; left: 0; z-index: 5; width: max-content; min-width: 10rem; max-width: calc(100vw - 2 * var(--edge)); max-height: min(60vh, 32rem); overflow-y: auto; margin: 8px 0 0; padding: 6px 0; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); list-style: none; }
  ul :global(:is(li > a, li > button)) { display: block; width: 100%; padding: 8px 16px; border: 0; background: none; color: inherit; text-align: left; text-decoration: none; cursor: pointer; }
  ul :global(:is(li > a, li > button):hover) { text-decoration: underline; }
  ul :global(:is(li > a, li > button):focus-visible) { outline-offset: -3px; }
</style>
