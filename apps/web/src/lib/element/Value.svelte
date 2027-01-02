<script lang="ts">
  import type { Field } from '@wikistead/document'

  /** One input for the value of a field. It works in a plain form as well. */
  interface Props {
    field: Field
    label: string
    name: string
    value: string
    /** The ids of what describes it. */
    describedBy?: string
    wrong?: boolean
    change(value: string): void
  }
  let { field, label, name, value, describedBy, wrong = false, change }: Props = $props()

  const id = $props.id()
  const { kind } = $derived(field)
  const LISTS: Partial<Record<Field['kind'], string>> = { image: 'element-images', color: 'element-colors' }
  const EXAMPLES: Partial<Record<Field['kind'], string>> = { color: 'teal or #1a7f8e', length: '50% or 20rem', link: 'the-lighthouse' }
  /** What a list offers. A value that is not in it any more stays visible. */
  const offers = $derived.by(() => {
    const items = kind === 'toggle' ? [{ value: 'true', text: 'Yes' }, { value: 'false', text: 'No' }] : [{ value: '', text: 'Nothing' }, ...(field.options ?? []).map((value) => ({ value, text: value }))]
    return value === '' || items.some((item) => item.value === value) ? items : [...items, { value, text: value }]
  })
</script>

<div>
  <label class="label" for={id}>{label}</label>
  {#if kind === 'choice' || kind === 'toggle'}
    {const shown = $derived(kind === 'toggle' && value === '' ? 'false' : value)}
    <select {id} {name} class="select" value={shown} aria-describedby={describedBy} aria-invalid={wrong || undefined} onchange={(event) => change(event.currentTarget.value)}>
      {#each offers as { value, text } (value)}<option {value} selected={value === shown}>{text}</option>{/each}
    </select>
  {:else}
    <input {id} {name} class="input" type="text" {value} maxlength={2000} inputmode={kind === 'number' ? 'decimal' : undefined} placeholder={EXAMPLES[kind]} list={LISTS[kind]}
      autocomplete="off" autocapitalize={kind === 'text' ? undefined : 'none'} spellcheck={kind === 'text' ? undefined : 'false'} aria-describedby={describedBy} aria-invalid={wrong || undefined}
      oninput={(event) => change(event.currentTarget.value)}>
  {/if}
</div>

<style>
  .input, .select { width: 100%; }
</style>
