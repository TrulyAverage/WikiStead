<script lang="ts">
  import type { LineChange } from '@wikistead/core'

  /** The lines of CSS that change. Null if too many do. */
  let { lines }: { lines: LineChange[] | null } = $props()
  const isGap = (index: number) => index > 0 && lines![index]!.kind === 'same' && lines![index - 1]!.kind === 'same' && lines![index]!.line > lines![index - 1]!.line + 1
</script>

{#if lines}
  <ol>
    {#each lines as { kind, line, text }, index (index)}
      <li class={[kind, isGap(index) && 'gap']}>
        <span class="number"><span class="hidden">{kind === 'added' ? 'Added line ' : kind === 'removed' ? 'Removed line ' : 'Line '}</span>{line}</span>
        <code>{#if kind === 'added'}<ins>{text}</ins>{:else if kind === 'removed'}<del>{text}</del>{:else}{text}{/if}</code>
      </li>
    {/each}
  </ol>
{:else}
  <p>Too much is different to show it line by line.</p>
{/if}

<style>
  ol { margin: 10px 0 0; padding: 0; list-style: none; font-size: 15px; }
  li { display: grid; grid-template-columns: 3.5em minmax(0, 1fr); padding: 1px 8px; border-left: 6px solid var(--line); }
  .gap { margin-top: 12px; }
  .number { color: var(--faint); }
  code { overflow-wrap: anywhere; white-space: pre-wrap; }
  .added { border-color: #3f7d3a; }
  .removed { border-color: var(--red); }
  ins { background: var(--green); text-decoration: none; }
  del { text-decoration-thickness: 1px; }
</style>
