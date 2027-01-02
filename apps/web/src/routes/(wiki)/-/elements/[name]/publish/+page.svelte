<script lang="ts">
  import type { ElementPart } from '@wikistead/elements'
  import { fieldChanges } from '#lib/element/changes.ts'
  import { PARTS } from '#lib/element/form.ts'
  import Canvas from '#lib/look/Canvas.svelte'
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import CssChanges from '#lib/theme/CssChanges.svelte'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const { element, draft, newer } = $derived(data)
  const address = $derived(`/-/elements/${element.name}`)
  const content = $derived(newer?.content ?? draft ?? element)
  const conflicts = $derived(newer?.conflicts ?? [])
  const isOpen = (part: ElementPart) => conflicts.includes(part)
  const changes = $derived(data.changed.filter((part) => !isOpen(part)))
  const who = $derived(newer?.by ?? 'Someone')
  const mistake = $derived(data.problems[0])
  const place = $derived(mistake && (mistake.part === 'fields' ? `#field-${mistake.field}` : mistake.line ? `#${mistake.part}-${mistake.line}` : `#set-${mistake.part}`))
  const pages = (number: number) => (number === 1 ? '1 page' : `${number} pages`)
  const say = (part: ElementPart, value: unknown) => (part === 'label' || part === 'about' ? String(value) || 'empty' : null)
</script>

{#snippet all(part: ElementPart, from: typeof content)}
  {#if part === 'fields'}<ul>{#each from.fields as field (field.name)}<li>{field.label}</li>{:else}<li>No fields</li>{/each}</ul>
  {:else if part === 'code' || part === 'css'}<details><summary>Show it</summary>{#if from[part]}<!-- svelte-ignore a11y_no_noninteractive_tabindex (it scrolls) --><pre tabindex="0" role="region" aria-label={PARTS[part]}>{from[part]}</pre>{:else}<p>None</p>{/if}</details>{/if}
{/snippet}

<svelte:head><title>Publish {element.label} – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Publish {element.label}</h1>
  {#if !draft}
    <p>Pages already show everything you changed in this element.</p>
    <p><a href={address}>Edit it</a></p>
  {:else}
    <form class="stack" method="post" action="?/publish" {@attach submit({ keep: true })}>
      <input type="hidden" name="base" value={element.versionId}>
      <input type="hidden" name="saved" value={draft.saved}>
      {#if mistake}<Notice><p>There {data.problems.length === 1 ? 'is a mistake' : `are ${data.problems.length} mistakes`} in the element, which cannot be published like this. <a href="{address}{place}">{PARTS[mistake.part]}{mistake.line ? `, line ${mistake.line}` : ''}</a>: {mistake.message}</p></Notice>{/if}
      <Problem {result} fields={['note', ...conflicts.map((part) => `keep:${part}`)]} />
      <p><strong>{data.pages === 0 ? 'No page has this element yet.' : data.pages === 1 ? '1 page changes at once.' : `${data.pages} pages change at once.`}</strong></p>
      {#if newer}
        <Notice><p>{who} published version {element.number} after you started. Your changes are added to it.</p></Notice>
        {#if conflicts.length > 0}
          <h2>What both of you changed</h2>
          {#each conflicts as part (part)}
            {const name = $derived(`keep:${part}`)}
            {const wrong = $derived(result?.problem?.field === name ? result.problem.message : null)}
            <fieldset aria-describedby={wrong ? `wrong-${part}` : undefined}>
              <legend class="label">{PARTS[part]}</legend>
              {#if wrong}<p class="wrong" id="wrong-{part}" role="alert">{wrong}</p>{/if}
              <label><input type="radio" {name} value="mine" required checked={result?.values?.[name] === 'mine'}> Yours{#if say(part, newer.content[part])}: {say(part, newer.content[part])}{/if}</label>
              {@render all(part, newer.content)}
              <label><input type="radio" {name} value="theirs" required checked={result?.values?.[name] === 'theirs'}> From {who}{#if say(part, newer.theirs[part])}: {say(part, newer.theirs[part])}{/if}</label>
              {@render all(part, newer.theirs)}
            </fieldset>
          {/each}
        {/if}
      {/if}

      <h2>Before and after</h2>
      <div class="both">
        <section aria-labelledby="before"><h3 id="before">Now</h3><Canvas><PageBody html={data.before} {...data.sheets} /></Canvas></section>
        <section aria-labelledby="after"><h3 id="after">{conflicts.length > 0 ? 'With your changes' : 'After publishing'}</h3>{#if data.after !== null}<Canvas><PageBody html={data.after} css="" /></Canvas>{:else}<p>It can be shown once the mistakes are gone.</p>{/if}</section>
      </div>

      {#if data.removedFields.length > 0}
        <h2>Fields that go away</h2>
        <ul>{#each data.removedFields as { name, label, pages: number } (name)}<li>{label}{#if number > 0}, which is filled in on {pages(number)}. What it says stays on {number === 1 ? 'the page' : 'the pages'}, but is no longer shown.{:else}, which no page fills in{/if}</li>{/each}</ul>
      {/if}

      {#if changes.length > 0}
        <h2>{newer ? 'What you changed' : 'What changes'}</h2>
        {#each changes as part (part)}
          <div>
            <h3>{PARTS[part]}</h3>
            {#if part === 'fields'}<ul>{#each fieldChanges(element.fields, content.fields) as change (change)}<li>{change}</li>{/each}</ul>
            {:else if part === 'code' || part === 'css'}<CssChanges lines={data[part]} />
            {:else}<p>“{element[part]}” becomes “{content[part]}”</p>{/if}
          </div>
        {/each}
      {:else if conflicts.length === 0}<p>Pages already show everything you changed.</p>{/if}

      <div class="narrow"><Field label="Note" name="note" value={result?.values?.note ?? ''} {result} maxlength={200} autocomplete="off" help="Says in the list of versions what this is about. You can leave it empty." /></div>
      <div class="actions">
        {#if changes.length > 0 || conflicts.length > 0}<button class="button">Publish</button>{/if}
        {#if newer}<button class="button quiet" formaction="?/join">Look at it in the editor first</button>{/if}
        <a class="button quiet" href="{address}{data.query}">Back to the editor</a>
      </div>
    </form>
  {/if}
</div>

<style>
  ul { margin: 10px 0 0; padding-left: 1.2em; }
  li { overflow-wrap: anywhere; }
  summary { width: fit-content; padding: 4px 0; cursor: pointer; text-decoration: underline; text-underline-offset: .16em; }
  pre { overflow-x: auto; }
  .both { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr)); gap: 28px 40px; }
  .both > * { min-width: 0; }
  .both h3 { margin: 0 0 10px; }
  fieldset label { display: flex; gap: 10px; align-items: center; padding: 4px 0; cursor: pointer; overflow-wrap: anywhere; }
  fieldset input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: var(--red); }
</style>
