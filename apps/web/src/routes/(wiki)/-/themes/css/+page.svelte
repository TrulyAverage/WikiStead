<script lang="ts">
  import { EXAMPLES } from '@wikistead/theme'
  import CssNames from '#lib/theme/CssNames.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<svelte:head><title>CSS in themes – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>CSS in themes</h1>
  <p>These names keep their meaning when WikiStead is updated. Text has no classes of its own, so use the names of HTML for it, such as <code>.ws-page h2</code>. Other names that start with <code>ws-</code> can change at any time.</p>
  <CssNames />
  <h2>Examples</h2>
  {#each EXAMPLES as { title, about, css } (title)}
    <h3>{title}</h3>
    <p>{about}</p>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (a wide example scrolls) -->
    <pre tabindex="0" role="region" aria-label={title}><code>{css}</code></pre>
  {/each}
</div>

<style>
  h3 { font-size: 16px; }
  pre { padding: 12px 16px; overflow-x: auto; border: 1px solid var(--line); }
</style>
