<script lang="ts">
  import type { FormResult } from '#lib/server/forms.ts'

  interface Props {
    legend: string
    name: string
    value: string
    options: { value: string; label: string; help?: string }[]
    result?: FormResult | null
  }
  let { legend, name, value = $bindable(), options, result = null }: Props = $props()
  const problem = $derived(result?.problem?.field === name ? result.problem.message : null)
</script>

<fieldset>
  <legend class="label">{legend}</legend>
  {#each options as option (option.value)}
    <label class="option">
      <input type="radio" {name} value={option.value} bind:group={value}>
      <span>
        <span class="name">{option.label}</span>
        {#if option.help}<span class="help">{option.help}</span>{/if}
      </span>
    </label>
  {/each}
  {#if problem}<p class="wrong">{problem}</p>{/if}
</fieldset>

<style>
  .option { display: flex; gap: 12px; padding: 11px 0; border-top: 1px solid var(--line); cursor: pointer; }
  input { flex: none; width: 20px; height: 20px; margin: 3px 0 0; accent-color: var(--red); }
  .name { font-weight: 650; }
  .help { display: block; }
</style>
