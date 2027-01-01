<script lang="ts">
  import type { WikiView } from '@wikistead/core'
  import type { Logo } from '@wikistead/theme'
  import type { Snippet } from 'svelte'
  import WikiLook from './WikiLook.svelte'

  /** The part of the website that belongs to a wiki: its name, its menu and what its people wrote. Themes change only this. */
  let { wiki, logo, children }: { wiki: WikiView | null; logo: Logo | null; children: Snippet } = $props()
</script>

<div class="ws-frame">
  <div class="ws-area">
    <WikiLook {wiki} {logo}>
      {#snippet sheet()}<main id="content" class="ws-sheet" tabindex="-1">{@render children()}</main>{/snippet}
    </WikiLook>
  </div>
</div>
