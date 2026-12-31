<script lang="ts">
  import LogList from '#lib/moderate/LogList.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<svelte:head><title>Operator log – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>Log</h1>
  {#if data.entries.length === 0}<p>The log is empty.</p>{/if}
  <LogList entries={data.entries} profile={(name) => `/-/operator/accounts?name=${encodeURIComponent(name)}`} />
  {#if data.next}<a class="button quiet" href="?before={encodeURIComponent(data.next)}">Older entries</a>{/if}
</div>
