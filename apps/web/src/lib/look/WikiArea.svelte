<script lang="ts">
  import '@wikistead/theme/area.css'
  import type { WikiView } from '@wikistead/core'
  import type { Snippet } from 'svelte'
  import WikiMenu from './WikiMenu.svelte'

  /** The part of the website that belongs to a wiki: its name, its menu and what its people wrote. Themes change only this. */
  let { wiki, children }: { wiki: WikiView | null; children: Snippet } = $props()
</script>

<div class="ws-frame">
  <div class="ws-area">
    <div class="ws-layout">
      {#if wiki}
        <section class="ws-header" aria-label="About this wiki">
          <a class="ws-name lettering {wiki.lettering}" href="/">{wiki.name}</a>
          {#if wiki.description}<p class="ws-description">{wiki.description}</p>{/if}
        </section>
        <WikiMenu entries={wiki.menu} />
      {/if}
      <main id="content" class="ws-sheet" tabindex="-1">{@render children()}</main>
    </div>
  </div>
</div>
