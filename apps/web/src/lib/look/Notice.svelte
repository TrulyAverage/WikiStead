<script lang="ts">
  import type { Snippet } from 'svelte'

  /** Something that waits for an answer, or that just happened. */
  let { children, status = false }: { children: Snippet; status?: boolean } = $props()
</script>

<div class="notice" role={status ? 'status' : undefined}>{@render children()}</div>

<style>
  .notice {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 24px;
    align-items: center;
    justify-content: space-between;
    padding: 14px 18px;
    background: var(--yellow);
    overflow-wrap: anywhere;
  }
</style>
