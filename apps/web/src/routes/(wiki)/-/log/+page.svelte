<script lang="ts">
  import LogList from '#lib/moderate/LogList.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()

  const GROUPS = [['', 'Everything'], ['people', 'Members'], ['pages', 'Pages'], ['moderation', 'Moderation'], ['settings', 'Settings']] as const
  const older = $derived(new URLSearchParams({ person: data.person, about: data.group ?? '', before: data.next ?? '' }))
</script>

<svelte:head>
  <title>Log – {data.wiki?.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>Log</h1>
  <form class="filter">
    <label>Person <input class="input" name="person" value={data.person} autocomplete="off" autocapitalize="none" spellcheck="false" size="16"></label>
    <label>About
      <select class="select" name="about" value={data.group ?? ''}>
        {#each GROUPS as [value, label] (value)}<option {value} selected={value === (data.group ?? '')}>{label}</option>{/each}
      </select>
    </label>
    <button class="button quiet">Filter</button>
  </form>
  {#if data.entries.length === 0}<p>{data.person || data.group ? 'Nothing in the log matches this.' : 'The log is empty.'}</p>{/if}
  <LogList entries={data.entries} />
  {#if data.next}<a class="button quiet" href="?{older}">Older entries</a>{/if}
</div>

<style>
  .filter { display: flex; flex-wrap: wrap; gap: 10px 20px; align-items: center; }
  label { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; max-width: 100%; font-weight: 650; }
  .input { width: auto; max-width: 100%; }
  .select, .input { font-weight: 400; }
</style>
