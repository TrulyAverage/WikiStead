<script lang="ts">
  import Canvas from '#lib/look/Canvas.svelte'
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const result = $derived(form as FormResult | null)
  let from = $derived(result?.values?.from ?? 'card')
</script>

<svelte:head><title>Make an element – {data.wiki?.name}</title></svelte:head>

<form class="screen stack" method="post" {@attach submit({ keep: true })}>
  <h1>Make an element</h1>
  <p>Start from an example and change whatever you like. You can change or delete the element later.</p>
  <Problem {result} fields={['label', 'name']} />
  <fieldset>
    <legend class="label">Start from</legend>
    <div class="examples">
      {#each data.starters.list as { id, label, about, html }, index (id)}
        <label class="example">
          <span class="choice"><input type="radio" name="from" value={id} required checked={from === id} onchange={() => { from = id }}> <span>{id === 'empty' ? 'Nothing' : label}{#if about}<span class="help">{about}</span>{/if}</span></span>
          <span class="picture" aria-hidden="true" inert>
            {#if id !== 'empty'}<Canvas><PageBody {html} css={index === 1 ? data.starters.css : ''} own={index === 1 ? data.starters.own : ''} /></Canvas>{/if}
          </span>
        </label>
      {/each}
    </div>
  </fieldset>
  <div class="narrow stack">
    <Field label="Name" name="label" value={result?.values?.label ?? ''} {result} maxlength={60} autocomplete="off" help="What people see when they choose it. Leave it empty to keep the name above." />
    <Field label="Name in code" name="name" value={result?.values?.name ?? ''} {result} maxlength={40} autocomplete="off" autocapitalize="none" spellcheck="false" help="Small letters, digits and hyphens, such as character-card. Leave it empty to make one from the name." />
    <button class="button">Make element</button>
  </div>
</form>

<style>
  .examples { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 24rem), 1fr)); gap: 28px 36px; }
  .example { display: block; min-width: 0; cursor: pointer; }
  .choice { display: flex; gap: 12px; margin-bottom: 10px; font-weight: 650; }
  .choice .help { display: block; font-weight: 400; }
  .choice input { flex: none; width: 20px; height: 20px; margin: 3px 0 0; accent-color: var(--red); }
  .picture { display: block; max-height: 15rem; overflow: hidden; }
</style>
