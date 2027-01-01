<script lang="ts">
  import { themeSettings } from '@wikistead/theme'
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import Change from '#lib/theme/Change.svelte'
  import { changesOf, inWords, placesOf } from '#lib/theme/values.ts'
  import { warningsOf } from '#lib/theme/warnings.ts'
  import Warnings from '#lib/theme/Warnings.svelte'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const { theme, draft, newer } = $derived(data)
  const values = $derived(newer?.values ?? draft?.values ?? theme.values)
  const conflicts = $derived(newer?.conflicts ?? [])
  const isOpen = (name: string) => conflicts.some(({ setting }) => setting === name)
  const changes = $derived(changesOf(theme.values, values).filter(({ name }) => !isOpen(name)))
  const theirs = $derived((newer?.changed ?? []).filter((name) => !isOpen(name)))
  const warnings = $derived(warningsOf(values, data.images))
  const places = $derived(placesOf(data.usedBy))
  const who = $derived(newer?.by ?? 'Someone')
</script>

<svelte:head><title>Publish {theme.name} – {data.wiki?.name}</title></svelte:head>

<div class="screen stack narrow">
  <h1>Publish {theme.name}</h1>
  {#if !draft}
    <p>Readers already see everything you changed in this theme.</p>
    <p><a href="/-/themes/{theme.id}">Edit its look</a></p>
  {:else}
    <form class="stack" method="post" action="?/publish" {@attach submit({ keep: true })}>
      <input type="hidden" name="base" value={theme.versionId}>
      <input type="hidden" name="saved" value={draft.saved}>
      <Problem {result} fields={['note', ...conflicts.map(({ setting }) => `keep:${setting}`)]} />
      {#if newer}
        <Notice><p>{who} published version {theme.number} after you started. Your changes are added to it.</p></Notice>
        {#if theirs.length > 0}
          <h2>What {who} changed</h2>
          <ul>{#each theirs as name (name)}<li>{themeSettings[name]!.label}: {inWords(name, theme.values[name] ?? themeSettings[name]!.default)}</li>{/each}</ul>
        {/if}
        {#if conflicts.length > 0}
          <h2>What both of you changed</h2>
          {#each conflicts as { setting, mine, theirs } (setting)}
            {const name = $derived(`keep:${setting}`)}
            {const wrong = $derived(result?.problem?.field === name ? result.problem.message : null)}
            <fieldset aria-describedby={wrong ? `wrong-${setting}` : undefined}>
              <legend class="label">{themeSettings[setting]!.label}</legend>
              {#if wrong}<p class="wrong" id="wrong-{setting}" role="alert">{wrong}</p>{/if}
              <label><input type="radio" {name} value="mine" required checked={result?.values?.[name] === 'mine'}> Yours: {inWords(setting, mine)}</label>
              <label><input type="radio" {name} value="theirs" required checked={result?.values?.[name] === 'theirs'}> From {who}: {inWords(setting, theirs)}</label>
            </fieldset>
          {/each}
        {/if}
      {/if}

      {#if changes.length > 0}
        <h2>{newer ? 'What you changed' : 'What changes'}</h2>
        <ul>{#each changes as change (change.name)}<li><Change {...change} /></li>{/each}</ul>
      {:else if conflicts.length === 0}<p>Readers already see everything you changed.</p>{/if}

      <h2>Where it is used</h2>
      {#if places.length > 0}<ul>{#each places as place (place)}<li>{place}</li>{/each}</ul>
      {:else}<p>Nothing uses this theme yet, so readers will not notice. You can choose where to use it on the <a href="/-/themes">list of themes</a>.</p>{/if}

      {#if warnings.length > 0}<Warnings {warnings} controls="/-/themes/{theme.id}" />{/if}
      <Field label="Note" name="note" value={result?.values?.note ?? ''} {result} maxlength={200} autocomplete="off" help="Says in the list of versions what this is about. You can leave it empty." />
      <div class="actions">
        {#if changes.length > 0 || conflicts.length > 0}<button class="button">{warnings.length > 0 ? 'Publish anyway' : 'Publish'}</button>{/if}
        {#if newer}<button class="button quiet" formaction="?/join">Look at it in the editor first</button>{/if}
        <a class="button quiet" href="/-/themes/{theme.id}">Back to the editor</a>
      </div>
    </form>
  {/if}
</div>

<style>
  ul { margin: 10px 0 0; padding-left: 1.2em; }
  li { overflow-wrap: anywhere; }
  fieldset label { display: flex; gap: 10px; align-items: center; padding: 4px 0; cursor: pointer; overflow-wrap: anywhere; }
  fieldset input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: var(--red); }
</style>
