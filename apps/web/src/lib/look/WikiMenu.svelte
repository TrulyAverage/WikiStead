<script lang="ts">
  import type { MenuEntry, MenuLink } from '@wikistead/core'
  import { page } from '$app/state'
  import Menu from './Menu.svelte'

  /** The menu of a wiki. On narrow screens it opens with a button. */
  let { entries }: { entries: MenuEntry[] } = $props()

  const hrefOf = (to: string) => (to.startsWith('/') || to.startsWith('https:') ? to : to === 'home' ? '/' : encodeURI(`/${to}`))
  /** Opens under its button and closes again after a choice or with Escape. Without scripts only the button does that. */
  function closing(menu: HTMLDetailsElement) {
    menu.addEventListener('click', (event) => { if ((event.target as Element).closest('a')) menu.open = false })
    menu.addEventListener('keydown', (event) => {
      // A group that is open closes first.
      if (event.key !== 'Escape' || !menu.open || (event.target as Element).closest('.ws-group[open]')) return
      menu.open = false
      menu.querySelector('summary')?.focus()
    })
  }
</script>

{#snippet link({ label, to }: MenuLink)}
  {const href = $derived(hrefOf(to))}
  <li><a {href} aria-current={page.url.pathname + page.url.search === href ? 'page' : undefined}>{label}</a></li>
{/snippet}

{#if entries.length > 0}
  <nav class="ws-menu" aria-label="Wiki">
    <details class="ws-fold" {@attach closing}>
      <summary>Menu</summary>
      <ul class="ws-links">
        {#each entries as entry, index (index)}
          {#if 'links' in entry}
            <li><Menu label={entry.label} group>{#each entry.links as inner, at (at)}{@render link(inner)}{/each}</Menu></li>
          {:else}{@render link(entry)}{/if}
        {/each}
      </ul>
    </details>
  </nav>
{/if}

<style>
  summary { width: fit-content; padding: 4px 0; font-weight: 650; cursor: pointer; }
  li { min-width: 0; overflow-wrap: anywhere; }
  a { color: inherit; }
  a[aria-current] { font-weight: 700; text-decoration-thickness: 3px; }
  @media (max-width: 600px) {
    .ws-links { flex-direction: column; align-items: stretch; padding: 8px 0; }
    .ws-links :global(.ws-group > ul) { position: static; width: auto; max-height: none; padding: 4px 0 0 16px; border: 0; background: none; color: inherit; }
  }
  /* Wide screens always show the links. Browsers that cannot do this keep the button. */
  @supports selector(::details-content) {
    @media (min-width: 601px) {
      .ws-fold > summary { display: none; }
      .ws-fold::details-content { content-visibility: visible; display: block; }
    }
  }
</style>
