<script lang="ts">
  import type { WaitingChange } from '@wikistead/core'
  import When from '#lib/look/When.svelte'
  import Author from './Author.svelte'
  import { waitingName } from './revisions.ts'

  let { changes }: { changes: WaitingChange[] } = $props()
</script>

<ul>
  {#each changes as change (change.id)}
    <li>
      <p><a href="/-/waiting/{change.id}">{change.title}</a> {waitingName(change)} by <Author author={change.author} /></p>
      <p class="more"><span class="faint"><When date={change.at} /> UTC</span>{#if change.summary}<span>{change.summary}</span>{/if}</p>
      {#if change.status === 'declined'}<p class="reason">{change.reason ? `Declined: ${change.reason}` : 'Declined without a reason.'}</p>{/if}
    </li>
  {/each}
</ul>

<style>
  ul { padding: 0; list-style: none; }
  li { padding: 12px 0; border-top: 1px solid var(--line); }
  li > p:first-child a { margin-right: 8px; font-weight: 650; }
  .more { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 16px; }
  .reason { margin-top: 4px; }
</style>
