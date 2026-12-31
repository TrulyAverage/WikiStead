<script lang="ts">
  import type { ReportGroup } from '@wikistead/core'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import Reports from '#lib/moderate/Reports.svelte'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const next = $derived(new URLSearchParams({ ...(data.settled && { settled: '' }), before: data.next ?? '' }))
  function href({ kind, id, address, deleted }: ReportGroup['about']): string {
    if (kind === 'person') return `/-/person/${encodeURIComponent(address)}`
    if (kind === 'file') return deleted ? '/-/files?deleted' : `/-/files/view/${encodeURIComponent(address)}`
    return deleted ? `/-/deleted/${id}` : address === 'home' ? '/' : encodeURI(`/${address}`)
  }
</script>

<svelte:head>
  <title>{data.settled ? 'Settled reports' : 'Reports'} – {data.wiki?.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>{data.settled ? 'Settled reports' : 'Reports'}</h1>
  <p>{#if data.settled}<a href="/-/reports">Open reports</a>{:else}<a href="/-/reports?settled">Settled reports</a>{/if}</p>
  {#if form?.done}<Notice status><p>Settled.</p></Notice>{/if}
  <Problem result={form} />
  {#if data.groups.length === 0}<p>{data.settled ? 'Nothing was settled yet.' : 'There are no open reports.'}</p>{/if}
  <Reports groups={data.groups} {href} />
  {#if data.next}<a class="button quiet" href="?{next}">More reports</a>{/if}
</div>
