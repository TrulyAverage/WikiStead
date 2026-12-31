<script lang="ts">
  import type { License } from '@wikistead/core'
  import { LICENSE_NAMES } from '#lib/licenses.ts'
  import type { FormResult } from '#lib/server/forms.ts'

  let { value = $bindable(), result = null, help = '' }: { value: License; result?: FormResult | null; help?: string } = $props()
  const problem = $derived(result?.problem?.field === 'license' ? result.problem.message : null)
</script>

<div>
  <label class="label" for="license">License of the content</label>
  <select class="select" id="license" name="license" bind:value aria-describedby="about-license" aria-invalid={problem ? 'true' : undefined}>
    {#each Object.entries(LICENSE_NAMES) as [license, { name }] (license)}<option value={license} selected={license === value}>{name}</option>{/each}
  </select>
  {#if problem}<p class="wrong">{problem}</p>{/if}
  <div id="about-license">
    <p class="help">{LICENSE_NAMES[value]?.help}</p>
    {#if help}<p class="help">{help}</p>{/if}
  </div>
</div>

<style>
  .select { padding: 9px 8px; }
</style>
