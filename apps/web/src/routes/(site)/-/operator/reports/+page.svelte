<script lang="ts">
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import Reports from '#lib/moderate/Reports.svelte'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const next = $derived(new URLSearchParams({ ...(data.settled && { settled: '' }), before: data.next ?? '' }))
</script>

<svelte:head><title>{data.settled ? 'Settled reports about wikis' : 'Reports about wikis'} – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>{data.settled ? 'Settled reports about wikis' : 'Reports about wikis'}</h1>
  <p>{#if data.settled}<a href="/-/operator/reports">Open reports</a>{:else}<a href="/-/operator/reports?settled">Settled reports</a>{/if}</p>
  {#if form?.done}<Notice status><p>Settled.</p></Notice>{/if}
  <Problem result={form} />
  {#if data.groups.length === 0}<p>{data.settled ? 'Nothing was settled yet.' : 'There are no open reports.'}</p>{/if}
  <Reports groups={data.groups} href={({ address }) => `/-/operator/wikis?address=${encodeURIComponent(address)}`} profile={(name) => `/-/operator/accounts?name=${encodeURIComponent(name)}`} />
  {#if data.next}<a class="button quiet" href="?{next}">More reports</a>{/if}
</div>
