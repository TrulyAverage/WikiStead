<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import BlockFields from '#lib/moderate/BlockFields.svelte'
  import RevertItems from '#lib/moderate/RevertItems.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const RANGES = [['hour', 'Last hour'], ['day', 'Last day'], ['week', 'Last week'], ['all', 'Everything'], ['dates', 'Between two dates']] as const
  const { preview, range } = $derived(data)
  const { person, accountId, block: blockedNow } = $derived(data.profile)
  const result = $derived(form as FormResult | null)
  let chosen = $derived(range.name)
  let ready = $state(false)
  $effect(() => { ready = true })
  let block = $derived(result?.values ? Boolean(result.values.block) : false)

  const total = $derived(preview ? Object.values(preview.counts).reduce((sum, count) => sum + count, preview.waiting) : 0)
  const number = (count: number, one: string, many: string) => (count > 0 ? [`${count.toLocaleString('en-GB')} ${count === 1 ? one : many}`] : [])
  const parts = $derived(preview ? [
    ...number(preview.counts.edits, 'edit', 'edits'), ...number(preview.counts.pages, 'new page', 'new pages'), ...number(preview.counts.renames, 'move', 'moves'),
    ...number(preview.counts.deletions, 'deletion', 'deletions'), ...number(preview.counts.images, 'change to an image', 'changes to images'), ...number(preview.waiting, 'waiting change', 'waiting changes'),
  ] : [])
  const button = $derived(`Revert ${total.toLocaleString('en-GB')} ${total === 1 ? 'change' : 'changes'}${block && ready ? ' and block' : ''}`)
</script>

<svelte:head>
  <title>Revert changes by {person.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>Revert changes by {person.name}</h1>
  <form class="range" method="get">
    <div>
      <label class="label" for="range">Changes from</label>
      <select class="select" id="range" name="range" bind:value={chosen}>
        {#each RANGES as [value, label] (value)}<option {value} selected={value === range.name}>{label}</option>{/each}
      </select>
    </div>
    <div class="dates" hidden={ready && chosen !== 'dates'}>
      <Field label="First day" name="from" type="date" value={range.from} />
      <Field label="Last day" name="to" type="date" value={range.to} />
    </div>
    <button class="button quiet">Show</button>
  </form>
  {#if data.wrong}<p role="alert" class="wrong">{data.wrong}</p>{/if}

  {#if preview}
    {#if preview.hidden}<p>Some of this person's work is on pages you may not open. Ask an owner to finish this.</p>{/if}
    {#if total === 0}
      <p>There is nothing to revert in this time.</p>
    {:else}
      <h2>What goes back</h2>
      <p>{parts.join(', ')}. Pages and images return to how they were before. What the person began is deleted, and what waits is declined.</p>
      <RevertItems list={preview.reverted} />
    {/if}
    {#if preview.left.total > 0}
      <h2>What stays for you to look at</h2>
      <RevertItems list={preview.left} />
    {/if}
    {#if total > 0}
      <form class="narrow stack confirm" method="post" {@attach submit({ keep: true })}>
        <Problem {result} fields={['reason', ...(block ? ['until'] : [])]} />
        <input type="hidden" name="accountId" value={accountId}>
        <input type="hidden" name="since" value={preview.since?.toISOString() ?? ''}>
        <input type="hidden" name="ending" value={preview.until?.toISOString() ?? ''}>
        {#if !blockedNow && !person.deleted}
          <label class="check"><input type="checkbox" name="block" bind:checked={block}> Also block this person</label>
          <div class="stack" hidden={ready && !block}><BlockFields {result} /></div>
        {/if}
        <button class="button">{button}</button>
        <p class="help">You can undo this later.</p>
      </form>
    {/if}
  {/if}
</div>

<style>
  .range, .dates { display: flex; flex-wrap: wrap; gap: 14px 20px; align-items: end; }
  .select { padding-block: 11px; }
  .confirm { margin-top: 36px; padding-top: 20px; border-top: 2px solid var(--ink); }
  .check { display: flex; gap: 10px; align-items: center; font-weight: 650; cursor: pointer; }
  .check input { width: 20px; height: 20px; margin: 0; accent-color: var(--red); }
  [hidden] { display: none; }
</style>
