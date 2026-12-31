<script lang="ts">
  import type { Snippet } from 'svelte'
  import Field from '#lib/look/Field.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'

  /** The form for suspending a wiki or an account. `children` say what that does. */
  let { what, id, action, result, children }: { what: 'wiki' | 'account'; id: string; action: string; result: FormResult | null; children: Snippet } = $props()
</script>

<h2>Suspend this {what}</h2>
{@render children()}
<form class="narrow stack" method="post" {action} {@attach submit({ keep: true })}>
  <input type="hidden" name={what} value={id}>
  <Field label="Reason" name="reason" {result} value={result?.values?.reason} maxlength={300} autocomplete="off" required />
  <button class="button">Suspend {what}</button>
</form>
