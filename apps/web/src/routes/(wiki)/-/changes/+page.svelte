<script lang="ts">
  import ChangeList from '#lib/page/ChangeList.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()

  const STATES = [['', 'All'], ['waiting', 'Waiting'], ['approved', 'Approved by a moderator'], ['direct', 'Not needed']] as const
  const older = $derived(new URLSearchParams({ person: data.person, category: data.category ?? '*', approval: data.state ?? '', before: data.next ?? '' }))
</script>

<svelte:head>
  <title>Recent changes – {data.wiki?.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>Recent changes</h1>
  <form class="actions">
    <label>Person <input class="input" name="person" value={data.person} autocomplete="off" autocapitalize="none" spellcheck="false" size="16"></label>
    <label>Category
      <select class="select" name="category" value={data.category ?? '*'}>
        <option value="*" selected={data.category === undefined}>All</option>
        {#each data.categories as { name } (name)}<option value={name} selected={data.category === name}>{name || 'No category'}</option>{/each}
      </select>
    </label>
    <label>Approval
      <select class="select" name="approval" value={data.state ?? ''}>
        {#each STATES as [value, label] (value)}<option {value} selected={(data.state ?? '') === value}>{label}</option>{/each}
      </select>
    </label>
    <button class="button quiet">Filter</button>
    {#if data.person && data.wiki?.can.moderate}<a href="/-/revert/{encodeURIComponent(data.person)}">Revert changes by {data.person}</a>{/if}
  </form>

  {#if data.changes.length === 0}<p>No changes match this.</p>{/if}
  <ChangeList changes={data.changes} />
  {#if data.next}<a class="button quiet" href="?{older}">Older changes</a>{/if}
</div>

<style>
  form { gap: 12px 24px; }
  label { display: flex; flex-wrap: wrap; max-width: 100%; gap: 10px; align-items: center; font-weight: 650; }
  .input { width: auto; min-width: 0; font-weight: 400; }
  .select { padding: 9px 8px; font-weight: 400; }
</style>
