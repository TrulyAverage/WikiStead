<script lang="ts">
  import { refreshAll } from '$app/navigation'
  import Day from '#lib/look/Day.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { sizeOf } from '#lib/size.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const running = $derived(data.transfers.find(({ status }) => status === 'waiting' || status === 'running'))

  $effect(() => {
    if (!running) return
    const timer = setInterval(() => void refreshAll(), 5000)
    return () => clearInterval(timer)
  })
</script>

<svelte:head><title>Export {data.own.name} – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>Export {data.own.name}</h1>
  <p>An export is an archive of the whole wiki. You can keep it as a backup, or restore the wiki from it on any website that runs WikiStead. Only the latest archive is kept here, for 7 days.</p>
  <h2>What is in it</h2>
  <p>Every page and image with all its versions, the settings, and the log. It also has what readers cannot see: pages with view limits, deleted pages and images, and hidden texts. Think about who you give it to.</p>
  <h2>What is left out</h2>
  <p>Email addresses, reports, blocks, invitations and the changes that wait for approval.{#if data.waiting > 0}{' '}Right now {data.waiting === 1 ? '1 change waits' : `${data.waiting} changes wait`}. Approve what you want to keep first.{/if}</p>
  <Problem result={form} />
  {#if data.refused !== null}
    <Notice><p>The people who run this website do not allow exports of this wiki. Reason: {data.refused}</p></Notice>
  {:else if running}
    <div role="status">
      {#if running.status === 'waiting'}
        <p>The export waits for its turn. You get a mail when it is ready.</p>
      {:else}
        <p>The export is being made. You get a mail when it is ready.</p>
      {/if}
    </div>
    {#if running.status === 'running' && running.total > 0}
      <label class="progress">Progress <progress max={running.total} value={running.done}>{Math.floor(running.done / running.total * 100)} %</progress></label>
    {/if}
    <noscript><p>Reload this page to see how far it is.</p></noscript>
  {:else}
    <form method="post" {@attach submit()}><button class="button">Export this wiki</button></form>
  {/if}

  {#if data.transfers.some(({ status }) => status === 'ready' || status === 'failed')}
    <h2>Earlier exports</h2>
    <ul>
      {#each data.transfers.filter(({ status }) => status === 'ready' || status === 'failed') as transfer (transfer.id)}
        <li>
          <strong><Day date={transfer.at} /></strong>
          {#if transfer.available}
            <a href="/-/export/file/{transfer.id}" download>Download the archive</a> ({sizeOf(transfer.bytes ?? 0)}). It is there until <Day date={transfer.expiresAt!} />.
          {:else if transfer.status === 'ready'}
            This archive was removed, because it was older than 7 days or there is a newer one.
          {:else}
            This export failed. {transfer.problem?.message}
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  <p><a href="/-/account">Your account</a></p>
</div>

<style>
  ul { padding: 0; list-style: none; }
  li { padding: 10px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  .progress { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; font-weight: 650; }
  progress { flex: 1 1 12rem; max-width: 30rem; height: 14px; accent-color: var(--red); }
</style>
