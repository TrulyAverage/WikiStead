<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import type { FormResult } from '#lib/server/forms.ts'

  /** Why and for how long someone is blocked. */
  let { result }: { result: FormResult | null } = $props()

  const LENGTHS = [['day', 'A day'], ['week', 'A week'], ['month', 'A month'], ['date', 'Until a date'], ['permanent', 'Permanently']] as const
  let length = $derived(result?.values?.length ?? 'week')
  /** Without JavaScript the field for a date is always there. */
  let ready = $state(false)
  $effect(() => { ready = true })
  const id = $props.id()
</script>

<Field label="Reason" name="reason" value={result?.values?.reason ?? ''} {result} maxlength={300} autocomplete="off" help="The person and other moderators see it." />
<div>
  <label class="label" for={id}>Length</label>
  <select class="select" {id} name="length" bind:value={length}>
    {#each LENGTHS as [value, label] (value)}<option {value} selected={value === length}>{label}</option>{/each}
  </select>
</div>
<div hidden={ready && length !== 'date'}>
  <Field label={ready ? 'Date' : 'Date, if you chose one'} name="until" type="date" value={result?.values?.until ?? ''} {result} help="The block ends when this day begins, in UTC." />
</div>
