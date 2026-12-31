<script lang="ts">
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import When from '#lib/look/When.svelte'
  import RevertItems from '#lib/moderate/RevertItems.svelte'
  import Author from '#lib/page/Author.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const { revert } = $derived(data)
  const { undone } = $derived(revert)
</script>

<svelte:head>
  <title>Revert of changes by {revert.person.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>Changes by {revert.person.name}, reverted</h1>
  <p>
    <Author author={revert.by} /> reverted the changes by <Author author={revert.person} />
    {#if revert.since}from <When date={revert.since} /> to <When date={revert.until} /> UTC{:else}up to <When date={revert.until} /> UTC{/if}.
    {#if revert.waiting > 0}{revert.waiting === 1 ? 'One waiting change was' : `${revert.waiting} waiting changes were`} declined.{/if}
  </p>
  {#if undone}
    <Notice status>
      <p>Undone by {undone.by.name} on <When date={undone.at} /> UTC.{#if revert.notUndone.total === 0}{' '}Everything is as it was before the revert.{/if}</p>
    </Notice>
  {/if}
  {#if revert.hidden}<p>This revert includes pages you may not open. Only someone who may open all of them can undo it.</p>{/if}

  {#if revert.notUndone.total > 0}
    <h2>What could not be brought back</h2>
    <RevertItems list={revert.notUndone} />
  {/if}
  {#if revert.left.total > 0}
    <h2>Left for you to look at</h2>
    <RevertItems list={revert.left} />
  {/if}
  <h2>{undone ? 'What went back, until it was undone' : 'What went back'}</h2>
  {#if revert.reverted.total === 0}<p>No pages or images.</p>{:else}<RevertItems list={revert.reverted} />{/if}

  <Problem result={form as FormResult | null} />
  {#if revert.mayUndo}
    <form class="narrow stack" method="post" {@attach submit()}>
      <h2>Undo this revert</h2>
      <p>This brings the changes by {revert.person.name} back, except on pages that were changed since.</p>
      {#if data.blocked}<label class="check"><input type="checkbox" name="unblock"> Also lift the block</label>{/if}
      <button class="button quiet">Undo this revert</button>
    </form>
  {/if}
</div>

<style>
  form { margin-top: 36px; padding-top: 20px; border-top: 2px solid var(--ink); }
  form h2 { margin-top: 0; }
  .check { display: flex; gap: 10px; align-items: center; font-weight: 650; cursor: pointer; }
  .check input { width: 20px; height: 20px; margin: 0; accent-color: var(--red); }
</style>
