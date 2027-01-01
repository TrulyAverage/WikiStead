<script lang="ts">
  import '@wikistead/theme/area.css'
  import type { Snippet } from 'svelte'

  /** A page on a screen that does not belong to the wiki. Only the page has the theme. */
  let { children }: { children: Snippet } = $props()
</script>

<div class="ws-frame"><div class="ws-area ws-canvas">{@render children()}</div></div>
