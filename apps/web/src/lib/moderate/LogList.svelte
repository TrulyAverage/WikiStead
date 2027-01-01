<script lang="ts">
  import type { LogEntry } from '@wikistead/core'
  import Day from '#lib/look/Day.svelte'
  import When from '#lib/look/When.svelte'
  import { inWords, type Piece, type Words } from './log-words.ts'

  /** Entries of a log, day by day, in sentences. `profile` is where someone's name leads. */
  let { entries, profile = (name) => `/-/person/${encodeURIComponent(name)}` }: { entries: LogEntry[]; profile?(username: string): string } = $props()

  const days = $derived.by(() => {
    const days: { day: string; entries: (LogEntry & Words)[] }[] = []
    for (const entry of entries) {
      const day = entry.at.toISOString().slice(0, 10)
      if (days.at(-1)?.day !== day) days.push({ day, entries: [] })
      days.at(-1)!.entries.push({ ...entry, ...inWords(entry) })
    }
    return days
  })
</script>

{#each days as { day, entries } (day)}
  <section>
    <h2><Day date={new Date(day)} /></h2>
    <ul>
      {#each entries as entry (entry.id)}
        <li>
          <span class="faint"><When date={entry.at} timeOnly /></span>
          <div>
            <p>{#if entry.actor === 'operator'}An operator{:else}{@render part(entry.actor ?? 'Someone')}{/if}{' '}{#each entry.sentence as piece, index (index)}{@render part(piece)}{/each}{#if entry.imported}{' '}<span class="faint">(imported)</span>{/if}</p>
            {#each entry.more as line (line)}<p class="more">{line}</p>{/each}
          </div>
        </li>
      {/each}
    </ul>
  </section>
{/each}

{#snippet part(piece: Piece)}{#if typeof piece === 'string'}{piece}{:else if 'href' in piece}<a href={piece.href}>{piece.text}</a>{:else}<a href={profile(piece.username)}><bdi>{piece.name}</bdi></a>{/if}{/snippet}

<style>
  section { margin-top: 36px; }
  h2 { font-size: 20px; }
  ul { margin: 10px 0 0; padding: 0; list-style: none; }
  li { display: flex; gap: 14px; padding: 9px 0; border-top: 1px solid var(--line); }
  li > div { min-width: 0; }
  .more { font-size: 16px; color: var(--faint); }
</style>
