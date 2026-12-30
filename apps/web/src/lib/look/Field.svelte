<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { HTMLInputAttributes } from 'svelte/elements'
  import type { FormResult } from '#lib/server/forms.ts'

  interface Props extends Omit<HTMLInputAttributes, 'form'> {
    label: string
    name: string
    help?: string
    result?: FormResult | null
    value?: string
    /** Shown right after the input, such as the rest of an address. */
    after?: Snippet
  }
  let { label, name, help, result = null, value = $bindable(''), after, type = 'text', ...rest }: Props = $props()

  const id = $props.id()
  const problem = $derived(result?.problem?.field === name ? result.problem.message : null)
  const described = $derived([help ? `${id}-help` : '', problem ? `${id}-wrong` : ''].filter(Boolean).join(' ') || undefined)
  let shown = $state(false)
  let ready = $state(false)
  $effect(() => { ready = true })
</script>

<div>
  <label class="label" for={id}>{label}</label>
  <div class="row">
    <input {...rest} {id} {name} class="input" type={shown ? 'text' : type} bind:value
      aria-describedby={described} aria-invalid={problem ? 'true' : undefined}>
    {@render after?.()}
    {#if type === 'password' && ready}
      <button type="button" class="button quiet" aria-pressed={shown} aria-label="Show password" onclick={() => { shown = !shown }}>
        {shown ? 'Hide' : 'Show'}
      </button>
    {/if}
  </div>
  {#if problem}<p class="wrong" id="{id}-wrong">{problem}</p>{/if}
  {#if help}<p class="help" id="{id}-help">{help}</p>{/if}
</div>

<style>
  .row { display: flex; align-items: stretch; }
  .input { flex: 1; min-width: 0; }
  .button { border-left: 0; }
  .help { margin-top: 5px; }
</style>
