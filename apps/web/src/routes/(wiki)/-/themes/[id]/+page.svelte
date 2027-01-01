<script lang="ts">
  import { checkTheme, type CssProblem, logoOf, type ThemePart, themeSettings, type ThemeValue, type ThemeValues } from '@wikistead/theme'
  import { onMount, tick, untrack } from 'svelte'
  import { beforeNavigate, goto } from '$app/navigation'
  import Images from '#lib/edit/Images.svelte'
  import PreviewFrame from '#lib/edit/PreviewFrame.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import Controls from '#lib/theme/Controls.svelte'
  import type { Answer } from '#lib/theme/css-worker.ts'
  import CssOff from '#lib/theme/CssOff.svelte'
  import CssField from '#lib/theme/CssField.svelte'
  import Tabs from '#lib/theme/Tabs.svelte'
  import ThemePreview from '#lib/theme/ThemePreview.svelte'
  import { hintsFor } from '#lib/theme/css-hints.ts'
  import { focusSetting, liveSheet } from '#lib/theme/live.ts'
  import { overriddenBy, setDirectly } from '#lib/theme/overridden.ts'
  import { Saving } from '#lib/theme/saving.svelte.ts'
  import { readTheme, withValue } from '#lib/theme/values.ts'
  import { fixWarning, warningsOf } from '#lib/theme/warnings.ts'
  import Warnings from '#lib/theme/Warnings.svelte'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const { theme, draft } = $derived(data)

  /** A form that came back holds more than the draft: what was typed, allowed or not. */
  function start(): { values: ThemeValues; css: string; typed: Record<string, string>; wrong: Record<string, string> } {
    const sent = result?.problem && result.values?.base ? result.values : null
    if (!sent) return { values: (draft ?? theme).values, css: (draft ?? theme).css, typed: {}, wrong: {} }
    const { values, wrong } = readTheme((name) => sent[name] ?? '')
    return { values, wrong, css: sent.css ?? '', typed: Object.fromEntries(Object.keys(wrong).map((name) => [name, sent[`set:${name}`] ?? ''])) }
  }
  const first = untrack(start)
  let values = $state.raw(first.values)
  let typed: Record<string, string> = $state(first.typed)
  let wrong: Record<string, string> = $state(first.wrong)
  let css = $state(first.css)
  /** What the CSS says, and where settings show. Null until it is read here. */
  let written: Pick<Answer, 'rules' | 'uses'> | null = $state.raw(null)
  let lines = $state.raw(untrack(() => setDirectly(first.css === (draft ?? theme).css ? data.sets : [])))
  $effect(() => {
    // What is on the page counts, and settings can add to that.
    void [data.shown, values]
    const now = written
    if (!now) return
    const timer = setTimeout(() => { lines = overriddenBy(now.rules, now.uses, document.querySelector('.ws-area.draft') ?? document.createElement('i')) }, 200)
    return () => clearTimeout(timer)
  })
  let hints: CssProblem[] = $state.raw([])
  /** Until the CSS is read here for the first time, the style sheet from the server stays. */
  let read = $state(false)
  let problems: CssProblem[] = $state.raw(untrack(() => (first.css === (draft ?? theme).css ? data.problems : [])))
  let part: ThemePart = $state('colors')
  /** Which half of a theme is open once scripts run. */
  let side = $state('look')
  let field: ReturnType<typeof CssField> | undefined = $state.raw()
  const base = $derived(draft?.base ?? theme.versionId)
  const saved = $derived(result?.problem?.code === 'draft-changed' ? Number(result.problem.details.saved) : draft?.saved ?? 0)
  let show = $state(untrack(() => result?.values?.show ?? data.show))
  let address = $state(untrack(() => result?.values?.page ?? data.address))

  /** Whether scripts run. From then on the page changes with every input, and the draft saves itself. */
  let live = $state(false)
  const own = untrack(() => base)
  let images = $state.raw(untrack(() => data.images))
  let cssImages = $state.raw(untrack(() => data.cssImages))
  const saving = untrack(() => new Saving(`/-/themes/${theme.id}/draft`, saved, () => ({ values, css, base: own }), (found) => { images = { ...images, ...found.images }; cssImages = found.cssImages }))
  let sheet: ReturnType<typeof liveSheet> | undefined
  onMount(() => {
    sheet = liveSheet(({ compiled, rules, uses }) => {
      written = { rules, uses }
      problems = compiled.problems
      cssImages = compiled.images
      hints = hintsFor(rules)
      read = true
    })
    sheet.show(values)
    live = true
    void sheet.settle(source)
    const line = Number(/^#css-(\d+)$/.exec(location.hash)?.[1])
    if (line) void goToLine(problems.find((problem) => problem.line === line) ?? { line })
    if (result?.problem) saving.touch()
    const retry = () => { if (saving.state === 'failed') void saving.flush() }
    window.addEventListener('online', retry)
    return () => { window.removeEventListener('online', retry); sheet?.remove(); saving.stop() }
  })

  function change(name: string, value: unknown, text: string): void {
    const checked = checkTheme({ [name]: value })
    if (!checked.ok) {
      typed[name] = text
      wrong[name] = checked.problems[0]!.message
      return
    }
    delete typed[name]
    delete wrong[name]
    take(withValue(values, name, checked.values[name] ?? themeSettings[name]!.default as ThemeValue))
  }

  function take(next: ThemeValues): void {
    values = next
    sheet?.show(next)
    saving.touch()
  }
  const source = () => css
  function write(next: string): void {
    css = next
    sheet?.write(source)
    saving.touch()
  }

  let warnings = $state.raw(untrack(() => warningsOf(values, data.images, data.cssImages)))
  $effect(() => {
    const [now, known, named] = [values, images, cssImages]
    let timer: ReturnType<typeof setTimeout>
    const look = () => {
      // A warning that appears moves what is below it, which must not happen under someone's finger.
      if (document.querySelector('#theme [type="range"]:active')) timer = setTimeout(look, 300)
      else warnings = warningsOf(now, known, named)
    }
    timer = setTimeout(look, 300)
    return () => clearTimeout(timer)
  })
  async function fix(setting: string): Promise<void> {
    take(fixWarning(values, setting))
    delete typed[setting]
    delete wrong[setting]
    await goTo(setting)
  }

  let chooser: ReturnType<typeof Images> | null = $state.raw(null)
  const choose = (setting: string) => chooser?.open(undefined, ({ name }) => {
    change(setting, name, name)
    // It may have been uploaded just now.
    images = { ...images, [name]: 'ok' }
    void goTo(setting)
  })

  async function goToLine(place: { line?: number; column?: number }): Promise<void> {
    side = 'css'
    await tick()
    field?.goTo(place)
  }
  async function goTo(setting: string): Promise<void> {
    if (setting === 'css') return goToLine({})
    side = 'look'
    part = themeSettings[setting]!.part
    await tick()
    focusSetting(setting)
  }

  async function showPage(): Promise<void> {
    const query = new URLSearchParams(show === 'page' ? { show, page: address.trim() } : show ? { show } : {})
    await goto(`/-/themes/${theme.id}${query.size > 0 ? `?${query}` : ''}`, { replace: true, reset: false })
  }

  let suggested: { address: string; title: string }[] = $state.raw([])
  async function suggest(text: string): Promise<void> {
    const response = await fetch(`/-/pages/suggest?text=${encodeURIComponent(text)}`).catch(() => null)
    if (response?.ok && text === address) suggested = (await response.json() as { pages: typeof suggested }).pages
  }

  async function publish(event: MouseEvent): Promise<void> {
    if (!live) return
    event.preventDefault()
    const mistake = Object.keys(wrong)[0]
    if (mistake) return goTo(mistake)
    await sheet?.settle()
    // Whoever has to choose between two texts can still choose the other one.
    if (problems[0] && !data.newer) return goToLine(problems[0])
    if (await saving.flush()) await goto(`/-/themes/${theme.id}/publish`)
  }

  const unsaved = $derived(saving.pending)
  beforeNavigate(({ cancel, to, willUnload }) => {
    if (!unsaved || (!willUnload && to?.url.pathname === location.pathname)) return
    if (willUnload || !confirm('Leave without saving? Your last changes to the theme will be gone.')) cancel()
  })
  const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short' })
</script>

<svelte:head>
  <title>{theme.name} – {data.wiki?.name}</title>
  <link rel="stylesheet" href="/-/theme/fonts.css">
  {#if !live || (!read && first.css)}<link rel="stylesheet" href="/-/themes/{theme.id}/draft.css?{draft?.saved ?? theme.versionId}">{/if}
</svelte:head>

{#snippet image(setting: string)}
  {const name = $derived(String(values[setting] ?? ''))}
  <fieldset>
    <legend class="label">{themeSettings[setting]!.label}</legend>
    <input type="hidden" name="set:{setting}" value={name}>
    {#if name}
      <p class="image">{#if images[name] !== 'missing'}<img src="/-/theme/image/{encodeURIComponent(name)}" alt="">{/if}<span>{name}</span></p>
    {/if}
    <div class="actions">
      <button type="button" class="button quiet" id="set-{setting}" onclick={() => choose(setting)}>{name ? 'Choose another' : 'Choose an image'}</button>
      {#if name}<button type="button" class="button quiet" onclick={() => { change(setting, '', ''); void goTo(setting) }}>Remove</button>{/if}
    </div>
  </fieldset>
{/snippet}

<div class="screen">
  <!-- Pressing Enter in a field uses the first button of its form, which must only save. -->
  <button class="hidden" form="theme" tabindex="-1" aria-hidden="true">Save draft</button>
  <header>
    <h1>{theme.name}</h1>
    <div class="actions">
      <button class="button" form="theme" formaction="?/publish" onclick={publish}>Publish…</button>
      <a class="button quiet" href="/-/themes/{theme.id}/versions">Versions</a>
      <a class="button quiet" href="/-/themes">All themes</a>
    </div>
    <CssOff off={data.cssOff} />
    {#if data.renamed.length > 0}
      <Notice status>
        <p>Some images have another name in this wiki, and the theme now uses that:</p>
        <ul>{#each data.renamed as { from, to } (from)}<li>{from} is {to}</li>{/each}</ul>
      </Notice>
    {/if}
    {#if data.newer}
      <Notice><p>{data.newer.by ?? 'Someone'} published another version after you started. When you publish yours, you see what is different and can choose.</p></Notice>
    {/if}
    {#if data.others.length > 0}
      <p class="help">{new Intl.ListFormat('en-GB').format(data.others.map(({ username }) => username))} {data.others.length === 1 ? 'has a draft' : 'have drafts'} of this theme as well.</p>
    {/if}
    {#if !live || result?.problem?.code !== 'invalid'}<Problem {result} />{/if}
    <div class="bar">
      <div class="shown">
        <label for="show">Page to show</label>
        <select class="select" id="show" name="show" form="theme" bind:value={show} onchange={() => { if (live && show !== 'page') void showPage() }}>
          <option value="" selected={show === ''}>All elements</option>
          <option value="list" selected={show === 'list'}>A list</option>
          <option value="page" selected={show === 'page'}>A page of the wiki</option>
        </select>
        {#if !live || show === 'page'}
          <label for="address">Its address</label>
          <input class="input" id="address" name="page" form="theme" bind:value={address} oninput={() => void suggest(address)} list="pages" maxlength={200} autocomplete="off" autocapitalize="none" spellcheck="false">
          <datalist id="pages">{#each suggested as { address, title } (address)}<option value={address}>{title}</option>{/each}</datalist>
          <button class="button quiet" form="theme">{live ? 'Show' : 'Save and show'}</button>
        {/if}
      </div>
      {#if live ? saving.saved > 0 : draft}
        {#if !live}<p>Your draft is saved. Readers still see version {theme.number}.</p>{/if}
        <details>
          <summary>Discard draft</summary>
          <form class="stack" method="post" action="?/discard" onsubmit={() => saving.stop()}>
            <p>What you changed since version {theme.number} will be gone.</p>
            <button class="button quiet">Discard it</button>
          </form>
        </details>
      {/if}
    </div>
  </header>

  <div class={['sides', live && side === 'css' && 'code']}>
    <form id="theme" method="post" action="?/save" novalidate onsubmit={(event) => { if (!live) return; event.preventDefault(); void saving.flush(); if (show === 'page') void showPage() }}>
      <input type="hidden" name="base" value={base}>
      <input type="hidden" name="saved" value={saved}>
      <datalist id="theme-images">{#each data.names as name (name)}<option value={name}></option>{/each}</datalist>
      <Warnings {warnings} open={live ? goTo : undefined} fix={live ? fix : undefined} />
      {#if live}
        <Tabs label="Look or CSS" bind:selected={side} tabs={[{ name: 'look', label: 'Look', mistake: Object.keys(wrong).length > 0 }, { name: 'css', label: 'CSS', mistake: problems.length > 0 }]} />
      {/if}
      <div id="part-look" role={live ? 'tabpanel' : undefined} aria-labelledby={live ? 'tab-look' : undefined} hidden={live && side !== 'look'}>
        <Controls {values} published={theme.values} {typed} {wrong} {live} bind:part {change} images={live ? image : undefined} {lines} openLine={live ? (line) => void goToLine({ line }) : undefined} />
        {#if !live && data.mayUpload}<p class="add"><a href="/-/upload" target="_blank">Add an image to the wiki</a></p>{/if}
      </div>
      <div id="part-css" class="css" role={live ? 'tabpanel' : undefined} aria-labelledby={live ? 'tab-css' : undefined} hidden={live && side !== 'css'}>
        <CssField bind:this={field} {css} {problems} {hints} {live} open={side === 'css'} change={write} />
      </div>
      <div class="save">
        <a class="down" href="#look">See the page</a>
        {#if !live}<button class="button">Save draft</button>
        {:else if saving.state === 'failed'}<p class="wrong" role="alert">Your draft is not saved. {saving.message}</p>
        {:else if saving.state === 'elsewhere'}
          <div role="alert">
            <p class="wrong">You changed this theme in another window in the meantime. Nothing from here is saved any more.</p>
            <div class="actions">
              <button type="button" class="button quiet" onclick={() => void saving.keep()}>Keep what is here</button>
              <button type="button" class="button quiet" onclick={() => { saving.stop(); location.reload() }}>Load the other draft</button>
            </div>
          </div>
        {:else if unsaved}<p class="help">Not saved yet</p>
        {:else if saving.at && saving.saved === 0}<p class="help">This is what readers see, so there is no draft.</p>
        {:else if saving.at}<p class="help">Draft saved at {time.format(saving.at)}. Readers still see version {theme.number}.</p>
        {:else if draft}<p class="help">This is your draft. Readers still see version {theme.number}.</p>
        {:else}<p class="help">This is what readers see. Your changes become a draft.</p>{/if}
      </div>
    </form>
    <section id="look" aria-label="What it looks like">
      {#if data.shown && data.wiki}<PreviewFrame><ThemePreview wiki={data.wiki} logo={logoOf(values)} shown={data.shown} of="draft" choose={live ? goTo : undefined} /></PreviewFrame>
      {:else}<p>There is no page at this address that you can read.</p>{/if}
    </section>
  </div>
</div>

{#if live}<Images bind:this={chooser} insert={() => {}} leave={() => {}} mayUpload={data.mayUpload} action="/-/upload" existing waits={false} />{/if}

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
  .image { display: grid; gap: 6px; margin: 0 0 10px; overflow-wrap: anywhere; }
  .image img { max-width: 100%; max-height: 7rem; margin-right: auto; background: var(--soft); }
  .add { margin-top: 28px; }
  .css { margin-top: 48px; }
  [role='tabpanel'].css { margin-top: 0; }
  .save .wrong { margin: 0 0 8px; }
  .save { position: sticky; bottom: 0; margin-top: 28px; padding: 12px 0; background: var(--paper); }
  .down { float: right; margin-left: 16px; }
  @media (min-width: 900px) {
    .down { display: none; }
    .sides { grid-template-columns: minmax(0, 1fr) 22rem; align-items: start; }
    .sides.code { grid-template-columns: minmax(0, 1fr) minmax(22rem, 44%); }
    section { grid-area: 1 / 1; }
    #theme { position: sticky; top: 0; grid-area: 1 / 2; max-height: 100dvh; overflow-y: auto; padding: 4px 4px 0 24px; border-left: 1px solid var(--line); }
  }
</style>