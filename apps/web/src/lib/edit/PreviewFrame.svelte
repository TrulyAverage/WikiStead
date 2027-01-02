<script lang="ts">
  import type { Snippet } from 'svelte'

  /** Shows a page at the width it has on different screens. */
  let { children, label = 'Preview of the page' }: { children: Snippet; label?: string } = $props()

  const WIDTHS = [{ name: 'Phone', width: 360 }, { name: 'Tablet', width: 768 }, { name: 'Desktop', width: 1120 }]
  let chosen: number | null = $state(null)

  /** Starts with the largest screen that fits here. */
  function measure(frame: HTMLElement) {
    chosen = WIDTHS.findLast(({ width }) => width <= frame.clientWidth)?.width ?? WIDTHS[0]!.width
  }
</script>

{#if chosen !== null}
  <div class="widths" role="group" aria-label="Screen">
    {#each WIDTHS as { name, width } (name)}
      <button type="button" aria-pressed={chosen === width} onclick={() => { chosen = width }}>{name}</button>
    {/each}
  </div>
{/if}
<!-- svelte-ignore a11y_no_noninteractive_tabindex (it scrolls) -->
<div class={['frame', chosen !== null && 'sized']} role="region" aria-label={label} tabindex="0" {@attach measure}>
  <div style:width={chosen === null ? undefined : `${chosen}px`}>{@render children()}</div>
</div>

<style>
  .widths { display: flex; flex-wrap: wrap; gap: 8px 24px; margin: 20px 0 12px; }
  .widths button { padding: 4px 0; border: 0; border-bottom: 4px solid transparent; background: none; cursor: pointer; }
  .widths button:hover { border-color: var(--line); }
  .widths button[aria-pressed='true'] { border-color: var(--ink); font-weight: 650; }
  .frame { overflow-x: auto; }
  .sized { padding: 24px 0; background: var(--soft); }
  .sized > div { margin: 0 auto; background: var(--paper); }
</style>
