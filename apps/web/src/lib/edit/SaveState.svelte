<script lang="ts">
  import type { Saving } from '#lib/theme/saving.svelte.ts'

  /** Says whether a draft is saved, and what to do if not. */
  interface Props {
    saving: Pick<Saving, 'state' | 'message' | 'at' | 'saved' | 'pending' | 'keep' | 'stop'>
    what: 'theme' | 'element'
    /** The version that readers see. */
    number: number
    /** Whether the person came with a draft. */
    draft: boolean
  }
  let { saving, what, number, draft }: Props = $props()
  const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' })
</script>

{#if saving.state === 'failed'}<p class="wrong" role="alert">Your draft is not saved. {saving.message}</p>
{:else if saving.state === 'elsewhere'}
  <div role="alert">
    <p class="wrong">You changed this {what} in another window in the meantime. Nothing from here is saved any more.</p>
    <div class="actions">
      <button type="button" class="button quiet" onclick={() => void saving.keep()}>Keep what is here</button>
      <button type="button" class="button quiet" onclick={() => { saving.stop(); location.reload() }}>Load the other draft</button>
    </div>
  </div>
{:else if saving.pending}<p class="help">Not saved yet</p>
{:else if saving.at && saving.saved === 0}<p class="help">This is what readers see, so there is no draft.</p>
{:else if saving.at}<p class="help">Draft saved at {time.format(saving.at)}. Readers still see version {number}.</p>
{:else if draft}<p class="help">This is your draft. Readers still see version {number}.</p>
{:else}<p class="help">This is what readers see. Your changes become a draft.</p>{/if}

<style>
  .wrong { margin: 0 0 8px; }
</style>
