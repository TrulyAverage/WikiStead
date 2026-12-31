<script lang="ts">
  import type { RevisionView } from '@wikistead/core'

  /** What someone wrote about a change, and what a moderator hid of it. */
  let { revision }: { revision: RevisionView } = $props()
</script>

{#if revision.summary}<span class="summary">{revision.summary}</span>{/if}
{#if revision.summaryHidden || revision.contentHidden}<span class="note">{revision.summary === null || (revision.contentHidden && !revision.summaryHidden) ? 'Hidden by a moderator' : 'Hidden from readers'}</span>{/if}

<style>
  .summary { overflow-wrap: anywhere; }
  .note { padding: 0 8px; background: var(--pink); }
</style>
