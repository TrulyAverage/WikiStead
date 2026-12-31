<script lang="ts">
  import type { Author as Person, Change } from '@wikistead/core'
  import Day from '#lib/look/Day.svelte'
  import When from '#lib/look/When.svelte'
  import { eventName, FILE_EVENTS, waitingName } from '#lib/page/revisions.ts'
  import Author from '#lib/page/Author.svelte'
  import Summary from '#lib/page/Summary.svelte'
  import { pagePath, toolPath } from '#lib/page-path.ts'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()

  const days = $derived.by(() => {
    const days: { day: string; changes: Change[] }[] = []
    for (const change of data.changes) {
      const day = change.at.toISOString().slice(0, 10)
      if (days.at(-1)?.day !== day) days.push({ day, changes: [] })
      days.at(-1)!.changes.push(change)
    }
    return days
  })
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
  </form>

  {#if days.length === 0}<p>No changes match this.</p>{/if}
  {#each days as { day, changes } (day)}
    <section>
      <h2><Day date={new Date(day)} /></h2>
      <ul>
        {#each changes as change (change.id)}
          <li>
            <span class="time"><When date={change.at} timeOnly /></span>
            {#if change.on === 'page'}
              <div>
                <p><a class="what" href={change.page.deleted ? `/-/deleted/${change.page.id}` : pagePath(change.page)}>{change.page.title}</a> {eventName(change)} by <Author author={change.author} />{@render approval(change.approvedBy)}</p>
                <p class="more">
                  {#if change.number > 1 && !change.page.deleted && change.kind !== 'rename'}<a href={toolPath('compare', change.page, `?from=${change.number - 1}&to=${change.number}`)}>Compare</a>{/if}
                  <Summary revision={change} />
                </p>
              </div>
            {:else if change.on === 'waiting'}
              <p><a class="what" href="/-/waiting/{change.id}">{change.title}</a> {waitingName(change)} by <Author author={change.author} /></p>
            {:else}
              <p><a class="what" href={change.file.deleted ? '/-/files?deleted' : `/-/files/view/${encodeURIComponent(change.file.name)}`}>{change.file.name}</a> {FILE_EVENTS[change.kind]} by <Author author={change.author} />{@render approval(change.approvedBy)}</p>
            {/if}
          </li>
        {/each}
      </ul>
    </section>
  {/each}
  {#if data.next}<a class="button quiet" href="?{older}">Older changes</a>{/if}
</div>

{#snippet approval(moderator: Person | null)}{#if moderator}<span class="faint">, approved by {moderator.name}</span>{/if}{/snippet}

<style>
  form { gap: 12px 24px; }
  label { display: flex; flex-wrap: wrap; max-width: 100%; gap: 10px; align-items: center; font-weight: 650; }
  .input { width: auto; min-width: 0; font-weight: 400; }
  .select { padding: 9px 8px; font-weight: 400; }
  section { margin-top: 36px; }
  h2 { font-size: 20px; }
  ul { margin: 10px 0 0; padding: 0; list-style: none; }
  li { display: grid; grid-template-columns: 3.6rem minmax(0, 1fr); padding: 9px 0; border-top: 1px solid var(--line); }
  .time { color: var(--faint); font-variant-numeric: tabular-nums; }
  .what { font-weight: 650; margin-right: 8px; }
  .more { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 16px; }
</style>
