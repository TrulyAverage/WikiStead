<script lang="ts">
  import { logoOf, type ThemePart, type ThemeValues } from '@wikistead/theme'
  import { untrack } from 'svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import Controls from '#lib/theme/Controls.svelte'
  import ThemePreview from '#lib/theme/ThemePreview.svelte'
  import { readTheme } from '#lib/theme/values.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const { theme, draft } = $derived(data)

  /** A form that came back holds more than the draft: what was typed, allowed or not. */
  function start(): { values: ThemeValues; typed: Record<string, string>; wrong: Record<string, string> } {
    const sent = result?.problem && result.values?.base ? result.values : null
    if (!sent) return { values: draft?.values ?? theme.values, typed: {}, wrong: {} }
    const { values, wrong } = readTheme((name) => sent[name] ?? '')
    return { values, wrong, typed: Object.fromEntries(Object.keys(wrong).map((name) => [name, sent[`set:${name}`] ?? ''])) }
  }
  const first = untrack(start)
  let values = $state.raw(first.values)
  let typed: Record<string, string> = $state(first.typed)
  let wrong: Record<string, string> = $state(first.wrong)
  let part: ThemePart = $state('colors')
  const base = $derived(draft?.base ?? theme.versionId)
  const saved = $derived(result?.problem?.code === 'draft-changed' ? Number(result.problem.details.saved) : draft?.saved ?? 0)
  let show = $state(untrack(() => result?.values?.show ?? data.show))
  let address = $state(untrack(() => result?.values?.page ?? data.address))
</script>

<svelte:head>
  <title>{theme.name} – {data.wiki?.name}</title>
  <link rel="stylesheet" href="/-/theme/fonts.css">
  <link rel="stylesheet" href="/-/themes/{theme.id}/draft.css?{draft?.saved ?? theme.versionId}">
</svelte:head>

<div class="screen">
  <!-- Pressing Enter in a field uses the first button of its form, which must only save. -->
  <button class="hidden" form="theme" tabindex="-1" aria-hidden="true">Save draft</button>
  <header>
    <h1>{theme.name}</h1>
    <div class="actions">
      <button class="button" form="theme" formaction="?/publish">Publish…</button>
      <a class="button quiet" href="/-/themes/{theme.id}/versions">Versions</a>
      <a class="button quiet" href="/-/themes">All themes</a>
    </div>
    {#if data.newer}
      <Notice><p>{data.newer.by ?? 'Someone'} published another version after you started. When you publish yours, you see what is different and can choose.</p></Notice>
    {/if}
    {#if data.others.length > 0}
      <p class="help">{new Intl.ListFormat('en-GB').format(data.others.map(({ username }) => username))} {data.others.length === 1 ? 'has a draft' : 'have drafts'} of this theme as well.</p>
    {/if}
    <Problem {result} />
    <div class="bar">
      <div class="shown">
        <label for="show">Page to show</label>
        <select class="select" id="show" name="show" form="theme" bind:value={show}>
          <option value="" selected={show === ''}>All elements</option>
          <option value="list" selected={show === 'list'}>A list</option>
          <option value="page" selected={show === 'page'}>A page of the wiki</option>
        </select>
        <label for="address">Its address</label>
        <input class="input" id="address" name="page" form="theme" bind:value={address} maxlength={200} autocomplete="off" autocapitalize="none" spellcheck="false">
        <button class="button quiet" form="theme">Save and show</button>
      </div>
      {#if draft}
        <p>Your draft is saved. Readers still see version {theme.number}.</p>
        <details>
          <summary>Discard draft</summary>
          <form class="stack" method="post" action="?/discard">
            <p>What you changed since version {theme.number} will be gone.</p>
            <button class="button quiet">Discard it</button>
          </form>
        </details>
      {/if}
    </div>
  </header>

  <div class="sides">
    <form id="theme" method="post" action="?/save" novalidate>
      <input type="hidden" name="base" value={base}>
      <input type="hidden" name="saved" value={saved}>
      <datalist id="theme-images">{#each data.names as name (name)}<option value={name}></option>{/each}</datalist>
      <Controls {values} published={theme.values} {typed} {wrong} live={false} bind:part change={() => {}} />
      <div class="save"><button class="button">Save draft</button></div>
    </form>
    <section aria-label="What it looks like">
      {#if data.shown && data.wiki}<ThemePreview wiki={data.wiki} logo={logoOf(values)} shown={data.shown} of="draft" />
      {:else}<p>There is no page at this address that you can read.</p>{/if}
    </section>
  </div>
</div>

<style>
  header { display: grid; gap: 16px; margin-bottom: 28px; }
  .bar { display: flex; flex-wrap: wrap; gap: 12px 28px; align-items: center; }
  .shown { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: center; }
  .shown label { font-weight: 650; }
  .shown .input { width: 12rem; }
  details form { margin-top: 12px; }
  summary { width: fit-content; padding: 4px 0; cursor: pointer; text-decoration: underline; text-underline-offset: .16em; }
  .sides { display: grid; gap: 32px; }
  .sides > * { min-width: 0; }
  .save { position: sticky; bottom: 0; margin-top: 28px; padding: 12px 0; background: var(--paper); }
  section { border: 1px solid var(--line); }
  @media (min-width: 900px) {
    .sides { grid-template-columns: minmax(0, 1fr) 22rem; align-items: start; }
    section { grid-area: 1 / 1; }
    #theme { position: sticky; top: 0; grid-area: 1 / 2; max-height: 100dvh; overflow-y: auto; padding: 4px 4px 0 24px; border-left: 1px solid var(--line); }
  }
</style>
