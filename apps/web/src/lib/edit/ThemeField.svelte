<script lang="ts">
  import type { Look, ThemeOffer } from '@wikistead/core'
  import ThemeSample from '#lib/look/ThemeSample.svelte'
  import type { FormResult } from '#lib/server/forms.ts'

  interface Props {
    /** The theme chosen for the page, or nothing. */
    value: string
    offers: ThemeOffer[]
    usual: { from: 'category' | 'wiki'; look: Look }
    result: FormResult | null
  }
  let { value = $bindable(), offers, usual, result }: Props = $props()

  const problem = $derived(result?.problem?.field === 'theme' ? result.problem.message : null)
  const chosen = $derived(offers.find(({ id }) => id === value))
  const same = $derived(`Same as the ${usual.from}`)
  const options = $derived([
    { id: '', name: same, help: usual.look.name, values: offers.find(({ id }) => id === usual.look.id)?.values },
    ...offers.map(({ id, name, values }) => ({ id, name, help: null, values })),
    // Kept, so that saving does not change it behind the person's back.
    ...(value && !chosen ? [{ id: value, name: 'The one chosen before', help: null, values: undefined }] : []),
  ])
</script>

<details open={problem !== null}>
  <summary><span class="label">Theme</span> <span>{value ? chosen?.name ?? 'The one chosen before' : same}</span></summary>
  <fieldset>
    <legend class="hidden">Theme of this page</legend>
    <div class="options">
      {#each options as { id, name, help, values } (id)}
        <label>
          {#if values}<ThemeSample {values} />{/if}
          <span class="choice"><input type="radio" name="theme" value={id} bind:group={value}> <span>{name}{#if help}<span class="help">{help}</span>{/if}</span></span>
        </label>
      {/each}
    </div>
  </fieldset>
</details>
{#if problem}<p class="wrong">{problem}</p>{/if}

<style>
  summary { width: fit-content; padding: 4px 0; cursor: pointer; }
  summary .label { display: inline; margin-right: 12px; }
  fieldset { margin-top: 12px; }
  .options { display: grid; grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr)); gap: 20px 24px; }
  label { align-self: end; cursor: pointer; }
  .choice { display: flex; gap: 10px; padding: 8px 0; font-weight: 650; overflow-wrap: anywhere; }
  .help { display: block; margin: 0; font-weight: 400; }
  input { flex: none; width: 20px; height: 20px; margin: 2px 0 0; accent-color: var(--red); }
</style>
