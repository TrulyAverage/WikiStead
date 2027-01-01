<script lang="ts">
  import type { Author as Person, Change } from '@wikistead/core'
  import Day from '#lib/look/Day.svelte'
  import When from '#lib/look/When.svelte'
  import { pagePath, toolPath } from '#lib/page-path.ts'
  import Author from './Author.svelte'
  import { eventName, FILE_EVENTS, waitingName } from './revisions.ts'
  import Summary from './Summary.svelte'

  /** Changes to pages and images, day by day. */
  let { changes: all }: { changes: Change[] } = $props()

  const days = $derived.by(() => {
    const days: { day: string; changes: Change[] }[] = []
    for (const change of all) {
      const day = change.at.toISOString().slice(0, 10)
      if (days.at(-1)?.day !== day) days.push({ day, changes: [] })
      days.at(-1)!.changes.push(change)
    }
    return days
  })
</script>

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

{#snippet approval(moderator: Person | null)}{#if moderator}<span class="faint">, approved by <bdi>{moderator.name}</bdi></span>{/if}{/snippet}

<style>
  section { margin-top: 36px; }
  h2 { font-size: 20px; }
  ul { margin: 10px 0 0; padding: 0; list-style: none; }
  li { display: grid; grid-template-columns: 3.6rem minmax(0, 1fr); padding: 9px 0; border-top: 1px solid var(--line); }
  .time { color: var(--faint); font-variant-numeric: tabular-nums; }
  .what { font-weight: 650; margin-right: 8px; }
  .more { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 16px; }
</style>
