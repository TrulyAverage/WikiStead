<script lang="ts">
  import type { PageEntryInList } from '@wikistead/core'
  import { nameOf, pagePath } from '#lib/page-path.ts'

  let { pages, next, empty }: { pages: PageEntryInList[]; next: string | null; empty: string } = $props()
</script>

{#if pages.length === 0}
  <p>{empty}</p>
{:else}
  <ul>
    {#each pages as page (page.id)}
      <li><a href={pagePath(page)}>{page.title}</a> <span>{nameOf(page)}</span></li>
    {/each}
  </ul>
{/if}
{#if next}<a class="button quiet" href={next}>More pages</a>{/if}

<style>
  ul { padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 0 20px; padding: 9px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  a:not(.button) { flex: 0 1 26rem; font-weight: 650; min-width: 0; }
  span { color: var(--faint); min-width: 0; }
</style>
