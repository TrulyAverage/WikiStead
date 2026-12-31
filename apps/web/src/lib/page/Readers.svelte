<script lang="ts">
  import type { Role } from '@wikistead/core'
  import Notice from '#lib/look/Notice.svelte'
  import { AUDIENCES } from '#lib/roles.ts'
  import type { FormResult } from '#lib/server/forms.ts'

  /** Names who can read a page before and after a change. `action` is what the button says. */
  let { result, action }: { result: FormResult | null; action: string } = $props()
  const change = $derived(result?.problem?.code === 'viewers-change' ? result.problem.details as { before: Role; after: Role } : null)
</script>

{#if change}
  <div role="alert" tabindex="-1">
    <Notice>
      <div>
        <p>In this category, other people can read the page and its history.</p>
        <p>Until now: {AUDIENCES[change.before]}. Afterwards: {AUDIENCES[change.after]}.</p>
      </div>
      <button class="button" name="viewers" value={change.after}>{action}</button>
    </Notice>
  </div>
{/if}
