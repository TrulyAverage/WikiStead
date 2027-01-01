<script lang="ts">
  import { refreshAll } from '$app/navigation'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
  const { restore } = $derived(data)
  const { status } = $derived(restore)
  const running = $derived(status === 'waiting' || status === 'running')
  const problems = $derived((restore.problem?.details?.problems ?? []) as string[])
  const title = $derived(running ? `Restoring ${restore.name}` : status === 'failed' ? 'This wiki could not be restored' : restore.name)

  $effect(() => {
    if (!running) return
    const timer = setInterval(() => void refreshAll(), 3000)
    return () => clearInterval(timer)
  })
</script>

<svelte:head><title>{title} – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>{title}</h1>
  <div role="status">
    {#if status === 'waiting'}<p>The archive arrived. The restore waits for its turn. You get a mail when it is over.</p>
    {:else if status === 'running'}<p>The wiki is being restored. Nobody can open it before all of it is there. You get a mail when it is over.</p>
    {:else if status === 'ready'}<p>{restore.name} is restored.{#if data.needsApproval}{' '}The people who run this website check it before it opens to others.{/if}</p>{/if}
  </div>
  {#if running}
    {#if status === 'running' && restore.total > 0}
      <label class="progress">Progress <progress max={restore.total} value={restore.done}>{Math.floor(restore.done / restore.total * 100)} %</progress></label>
    {/if}
    <noscript><p>Reload this page to see how far it is.</p></noscript>
  {:else if status === 'failed'}
    <p>{restore.problem?.message} Nothing of the archive was kept, and the address is free again.</p>
    {#if problems.length > 0}
      <ul aria-label="Problems">
        {#each problems as problem, index (index)}<li><bdi>{problem}</bdi></li>{/each}
      </ul>
    {/if}
    <p><a class="button" href={data.again}>Try again</a></p>
  {:else}
    <p><a class="button" href={data.url}>Open the wiki</a></p>
  {/if}
</div>

<style>
  li { overflow-wrap: anywhere; }
  .progress { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; font-weight: 650; }
  progress { flex: 1 1 12rem; max-width: 30rem; height: 14px; accent-color: var(--red); }
</style>
