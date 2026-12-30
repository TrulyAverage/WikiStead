<script lang="ts">
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<svelte:head><title>Tags – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Tags</h1>
  {#if data.tags.length === 0}
    <p>No page has tags yet. Add them below the text when you edit a page.</p>
  {:else}
    <ul>
      {#each data.tags as { name, pages } (name)}<li><a href="/-/tags/{encodeURIComponent(name)}">{name} <span>{pages}</span></a></li>{/each}
    </ul>
  {/if}
  <p><a href="/-/pages">All pages</a></p>
</div>

<style>
  ul { display: flex; flex-wrap: wrap; gap: 10px 26px; padding: 0; list-style: none; }
  li { overflow-wrap: anywhere; }
  span { color: var(--faint); }
</style>
