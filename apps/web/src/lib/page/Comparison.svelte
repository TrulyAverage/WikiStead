<script lang="ts">
  import type { Comparison } from '@wikistead/core'
  import { nameOfTheme } from '#lib/theme-name.ts'

  /** What changed between two versions of a page. */
  let { comparison }: { comparison: Comparison } = $props()

  const { title, tags, theme, rows } = $derived(comparison)
  const same = $derived(!title && !theme && tags.added.length + tags.removed.length === 0 && rows.every(({ kind }) => kind === 'same'))
  const KINDS = { added: 'Added', removed: 'Removed', changed: 'Changed' }
</script>

<div class="stack">
  {#if same}<p>These versions are the same.</p>{/if}
  {#if title || theme || tags.added.length > 0 || tags.removed.length > 0}
    <ul class="facts">
      {#if title}<li>Title: {title.after}, was {title.before}</li>{/if}
      {#if theme}<li>Theme: {nameOfTheme(theme.after)}, was {nameOfTheme(theme.before)}</li>{/if}
      {#each tags.added as tag (tag)}<li>Tag added: {tag}</li>{/each}
      {#each tags.removed as tag (tag)}<li>Tag removed: {tag}</li>{/each}
    </ul>
  {/if}

  {#if !same}
    <ol>
      {#each rows as row, index (index)}
        {#if row.kind === 'same'}
          <li class="same">{row.count === 1 ? '1 part without changes' : `${row.count} parts without changes`}</li>
        {:else}
          <li class={row.kind}>
            <h2>{KINDS[row.kind]}: {row.label}</h2>
            {#if row.kind === 'changed'}
              {#if row.words.length > 0}
                <p class="text">{#each row.words as { kind, text }, index (index)}{#if kind === 'added'}<ins><span class="hidden">added: </span>{text}<span class="hidden"> end of addition </span></ins>{:else if kind === 'removed'}<del><span class="hidden">removed: </span>{text}<span class="hidden"> end of removal </span></del>{:else}{text}{/if}{/each}</p>
              {/if}
              {#each row.settings as { label, before, after } (label)}<p>{label}: {after || 'nothing'}, was {before || 'nothing'}</p>{/each}
              {#if row.formatting}<p>Links or formatting changed.</p>{/if}
            {:else}
              {#if row.text}<p class="text">{#if row.kind === 'added'}<ins>{row.text}</ins>{:else}<del>{row.text}</del>{/if}</p>{/if}
              {#each row.settings as { label, value } (label)}<p>{label}: {value}</p>{/each}
            {/if}
          </li>
        {/if}
      {/each}
    </ol>
  {/if}
</div>

<style>
  .facts { padding-left: 1.2em; }
  ol { padding: 0; list-style: none; }
  li { overflow-wrap: anywhere; }
  ol li { padding: 12px 0 12px 18px; border-left: 6px solid var(--line); }
  .same { color: var(--faint); font-size: 15px; }
  .added { border-color: #3f7d3a; }
  .removed { border-color: var(--red); }
  .changed { border-color: var(--ink); }
  h2 { margin-bottom: 4px; font-size: 16px; }
  .text { max-width: 75ch; white-space: pre-wrap; }
  ins { background: var(--green); text-decoration: underline; text-decoration-thickness: 2px; }
  del { background: var(--pink); text-decoration: line-through; }
</style>
