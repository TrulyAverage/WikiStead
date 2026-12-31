<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Author from '#lib/page/Author.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<svelte:head>
  <title>Blocked people – {data.wiki?.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>Blocked people</h1>
  {#if data.blocks.length === 0}<p>Nobody is blocked. You can block someone from their profile.</p>{/if}
  <ul>
    {#each data.blocks as block (block.accountId)}
      <li>
        <div>
          <p><Author author={block.person} /> {#if block.until}until <Day date={block.until} />{:else}permanently{/if}</p>
          <p>{block.reason}</p>
          <p class="faint">Blocked by {block.by} on <Day date={block.at} /></p>
        </div>
        {#if block.mayUnblock}
          <form method="post" action="/-/person/{encodeURIComponent(block.person.username)}/block?/unblock" {@attach submit()}>
            <input type="hidden" name="accountId" value={block.accountId}>
            <input type="hidden" name="back" value="list">
            <button class="button quiet" aria-label="Lift the block of {block.person.name}">Lift the block</button>
          </form>
        {/if}
      </li>
    {/each}
  </ul>
</div>

<style>
  ul { padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px 24px; padding: 12px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  li div { min-width: 0; }
</style>
