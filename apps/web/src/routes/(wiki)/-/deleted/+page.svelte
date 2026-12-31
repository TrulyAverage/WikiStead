<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import { nameOf } from '#lib/page-path.ts'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<svelte:head><title>Deleted pages – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Deleted pages</h1>
  {#if data.pages.length === 0}
    <p>There are no deleted pages.</p>
  {:else}
    <ul>
      {#each data.pages as page (page.id)}
        <li><a href="/-/deleted/{page.id}">{page.title}</a> <span>{nameOf(page)}</span> <span>Deleted <Day date={page.deletedAt} /></span></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  ul { padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 0 20px; padding: 9px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  a { flex: 0 1 26rem; font-weight: 650; min-width: 0; }
  span { color: var(--faint); min-width: 0; }
</style>
