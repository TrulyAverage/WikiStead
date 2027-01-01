<script lang="ts">
  import { logoOf } from '@wikistead/theme'
  import PreviewFrame from '#lib/edit/PreviewFrame.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { themeAddress } from '#lib/look/theme-address.ts'
  import When from '#lib/look/When.svelte'
  import Author from '#lib/page/Author.svelte'
  import { submit } from '#lib/submit.ts'
  import ThemePreview from '#lib/theme/ThemePreview.svelte'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const { theme, version } = $derived(data)
</script>

<svelte:head>
  <title>Version {version.number} of {theme.name} – {data.wiki?.name}</title>
  <link rel="stylesheet" href="{themeAddress(`${version.id}&preview`)}">
</svelte:head>

<div class="screen stack">
  <h1>Version {version.number} of <a href="/-/themes/{theme.id}">{theme.name}</a></h1>
  <p>Published <When date={version.at} /> UTC{#if version.author}{' '}by <Author author={version.author} />{/if}{#if version.note}: {version.note}{/if}</p>
  <Problem result={form} />
  <div class="actions">
    {#if version.number === theme.number}<p>Readers see this version now.</p>
    {:else}
      <form method="post" {@attach submit()}><input type="hidden" name="number" value={version.number}><button class="button">Bring back</button></form>
    {/if}
    <a class="button quiet" href="/-/themes/{theme.id}/versions">All versions</a>
  </div>
  {#if data.css}<details><summary>Its CSS</summary><pre>{data.css}</pre></details>{/if}
  {#if data.wiki}<PreviewFrame><ThemePreview wiki={data.wiki} logo={logoOf(version.values)} shown={data.shown} of="sample-{version.id}" /></PreviewFrame>{/if}
</div>
