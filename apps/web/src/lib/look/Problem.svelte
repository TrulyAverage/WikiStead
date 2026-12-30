<script lang="ts">
  import type { FormResult } from '#lib/server/forms.ts'

  /** Shows a problem that does not belong to one field. Fields show their own. */
  let { result, fields = [] }: { result: FormResult | null | undefined; fields?: string[] } = $props()
  const problem = $derived(result?.problem && !fields.includes(result.problem.field ?? '') ? result.problem : null)
</script>

{#if problem}
  <p class="problem" role="alert" tabindex="-1">{problem.message}</p>
{/if}

<style>
  .problem { padding: 12px 16px; border: 2px solid var(--red); color: var(--red); font-weight: 600; }
</style>
