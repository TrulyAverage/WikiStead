<script lang="ts">
  import type { ThemeEntry } from '@wikistead/core'
  import { logoOf } from '@wikistead/theme'
  import Field from '#lib/look/Field.svelte'
  import LiveSample from '#lib/look/LiveSample.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { themeAddress } from '#lib/look/theme-address.ts'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import CssOff from '#lib/theme/CssOff.svelte'
  import { placesOf } from '#lib/theme/values.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const of = (action: string, theme?: string) => (result?.action === action && (!theme || result.values?.theme === theme) ? result : null)
  const wiki = $derived({ name: data.wiki?.name ?? '', lettering: data.wiki?.lettering ?? 'sturdy', description: data.wiki?.description ?? '' })
  const main = $derived(data.themes.find(({ usedBy }) => usedBy.wiki))
  const list = (items: string[]) => new Intl.ListFormat('en-GB').format(items)
  const pages = (number: number) => (number === 1 ? '1 page' : `${number} pages`)

  /** Where else a theme is used, for the question whether to remove it. */
  function users({ usedBy: { categories, pages: number } }: ThemeEntry): string | null {
    const parts = [...(categories.length > 0 ? [`${categories.length === 1 ? 'the category' : 'the categories'} ${list(categories)}`] : []), ...(number > 0 ? [pages(number)] : [])]
    const text = list(parts)
    return text && `${text.charAt(0).toUpperCase()}${text.slice(1)} ${categories.length + number === 1 ? 'uses' : 'use'} it and will look like the rest of the wiki.`
  }
  function drafts({ drafts }: ThemeEntry): string {
    const people = drafts.map((name) => (name === data.person?.username ? 'you' : name)).sort((a, b) => Number(b === 'you') - Number(a === 'you'))
    return `Draft by ${list(people)}`
  }
</script>

<svelte:head>
  <title>Themes – {data.wiki?.name}</title>
  <link rel="stylesheet" href="/-/theme/starters.css">
  {#each data.themes as { versionId } (versionId)}<link rel="stylesheet" href="{themeAddress(`${versionId}&sample`)}">{/each}
</svelte:head>

<div class="screen stack">
  <h1>Themes</h1>
  <p>A theme sets the colors, the lettering and the layout of pages, lists and the menu. The bar at the top and the screens for running the wiki always stay the same.</p>
  {#if result?.done?.text}<Notice status><p>{result.done.text}</p></Notice>{/if}

  <CssOff off={data.cssOff} />

  <h2>Themes of this wiki</h2>
  <ul class="themes">
    {#each data.themes as theme (theme.id)}
      {const wrong = $derived(of('change', theme.id) ?? of('remove', theme.id))}
      <li>
        <LiveSample {...wiki} html={data.sample} of={theme.versionId} logo={logoOf(theme.values)} />
        <h3>{theme.name}</h3>
        {#each placesOf(theme.usedBy) as place (place)}<p class="help">{place}</p>{:else}<p class="help">Not used yet</p>{/each}
        {#if theme.css}<p class="help">Has CSS as well, which the picture leaves out</p>{/if}
        {#if theme.adminsOnly}<p class="help">Only admins can choose it</p>{/if}
        {#if theme.drafts.length > 0}<p class="help">{drafts(theme)}</p>{/if}
        <p class="edit"><a href="/-/themes/{theme.id}">Edit its look{' '}<span class="hidden">({theme.name})</span></a>, <a href="/-/themes/{theme.id}/file">save it as a file{' '}<span class="hidden">({theme.name})</span></a></p>
        <details open={wrong?.problem !== undefined}>
          <summary>Change</summary>
          <form class="stack" method="post" action="?/change" {@attach submit({ keep: true })}>
            <input type="hidden" name="theme" value={theme.id}>
            <Problem result={of('change', theme.id)} fields={['name']} />
            <Field label="Name" name="name" value={of('change', theme.id)?.values?.name ?? theme.name} result={of('change', theme.id)} required maxlength={60} autocomplete="off" />
            <label class="check"><input type="checkbox" name="adminsOnly" checked={theme.adminsOnly}> Only admins can choose it</label>
            <button class="button">Save</button>
          </form>
          {#if theme.usedBy.wiki}<p>Choose another theme for the whole wiki before you remove this one.</p>
          {:else}
            <form class="stack" method="post" action="?/remove" {@attach submit()}>
              <input type="hidden" name="theme" value={theme.id}>
              <Problem result={of('remove', theme.id)} />
              {#if users(theme)}<p>{users(theme)}</p>{/if}
              <button class="button quiet">Remove "{theme.name}"</button>
            </form>
          {/if}
        </details>
      </li>
    {/each}
  </ul>

  <h2>Where they are used</h2>
  <p>People who may edit a page can give it a theme of its own on the edit screen.</p>
  <form class="narrow stack" method="post" action="?/use" {@attach submit({ keep: true })}>
    <Problem result={of('use')} />
    <div>
      <label class="label" for="use-wiki">The whole wiki</label>
      <input type="hidden" name="was:wiki" value={main?.id}>
      <select class="select" id="use-wiki" name="wiki" value={main?.id}>
        {#each data.themes as { id, name } (id)}<option value={id} selected={id === main?.id}>{name}</option>{/each}
      </select>
    </div>
    {#each data.categories as category (category.name)}
      <div>
        <label class="label" for="use-{category.name}">Category {category.name}</label>
        <input type="hidden" name="was:category:{category.name}" value={category.theme ?? ''}>
        <select class="select" id="use-{category.name}" name="category:{category.name}" value={category.theme ?? ''}>
          <option value="" selected={category.theme === null}>Same as the wiki</option>
          {#each data.themes as { id, name } (id)}<option value={id} selected={id === category.theme}>{name}</option>{/each}
        </select>
      </div>
    {/each}
    <button class="button">Save where themes are used</button>
  </form>

  <h2>Add a theme</h2>
  <p>Your wiki gets a copy of its own. If you have a theme as a file, <a href="/-/themes/open">open the theme file</a>.</p>
  <form class="stack" method="post" action="?/add" {@attach submit()}>
    <Problem result={of('add')} fields={['name']} />
    <fieldset>
      <legend class="hidden">Start from</legend>
      <div class="themes">
        {#each data.starters as { id, label, description } (id)}
          <label>
            <LiveSample {...wiki} html={data.sample} of={id} />
            <span class="choice"><input type="radio" name="from" value={id} required checked={of('add')?.values?.from === id}> <span>{label}<span class="help">{description}</span></span></span>
          </label>
        {/each}
      </div>
    </fieldset>
    <div class="narrow"><Field label="Name of the new theme" name="name" value={of('add')?.values?.name ?? ''} result={of('add')} maxlength={60} autocomplete="off" help="Leave it empty to keep the name above." /></div>
    <button class="button">Add theme</button>
  </form>
</div>

<style>
  .themes { display: grid; grid-template-columns: repeat(auto-fill, 288px); gap: 36px 40px; margin-block: 24px 0; padding: 0; list-style: none; }
  .themes h3 { margin-top: 12px; }
  .themes .help { margin: 2px 0 0; }
  .edit { margin-top: 8px; }
  summary { width: fit-content; margin-top: 8px; padding: 4px 0; cursor: pointer; text-decoration: underline; text-underline-offset: .16em; }
  details[open] { padding-bottom: 8px; }
  details form { margin-top: 12px; }
  details form + form, details form + p { margin-top: 24px; }
  label { cursor: pointer; }
  .choice { display: flex; gap: 12px; margin-top: 12px; font-weight: 650; }
  .choice .help { display: block; font-weight: 400; }
  .choice input { flex: none; width: 20px; height: 20px; margin: 3px 0 0; accent-color: var(--red); }
</style>
