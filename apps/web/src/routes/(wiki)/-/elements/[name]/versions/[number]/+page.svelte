<script lang="ts">
  import PreviewFrame from '#lib/edit/PreviewFrame.svelte'
  import { KINDS, PARTS } from '#lib/element/form.ts'
  import Canvas from '#lib/look/Canvas.svelte'
  import When from '#lib/look/When.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
  const { version, number } = $derived(data)
  const { content } = $derived(version)
  const address = $derived(`/-/elements/${version.name}`)
</script>

<svelte:head><title>Version {number} of {content.label} – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Version {number} of <a href={address}>{content.label}</a></h1>
  <p>Published <When date={version.at} /> UTC{#if version.note}: {version.note}{/if}</p>
  <div class="actions">
    {#if version.current}<p>Readers see this version now.</p>
    {:else}
      <form method="post" action="{address}/versions"><input type="hidden" name="number" value={number}><button class="button">Bring back</button></form>
    {/if}
    <a class="button quiet" href="{address}/versions">All versions</a>
  </div>
  {#if version.changed.length > 0}<p>Different from what readers see now: {new Intl.ListFormat('en-GB').format(version.changed.map((part) => PARTS[part]))}</p>{/if}
  <PreviewFrame label="Preview of the element"><Canvas><PageBody {...data.view} /></Canvas></PreviewFrame>
  {#if content.about}<p>{content.about}</p>{/if}
  <h2>Fields</h2>
  {#if content.fields.length > 0}<ul>{#each content.fields as { name, label, kind, required } (name)}<li>{label} <code>[{name}]</code>: {KINDS[kind].toLowerCase()}{required ? ', must be filled in' : ''}</li>{/each}</ul>{:else}<p>None</p>{/if}
  <h2>Code</h2>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (it scrolls) -->
  <pre tabindex="0" role="region" aria-label="Code">{content.code}</pre>
  {#if content.css}
    <h2>CSS</h2>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (it scrolls) -->
    <pre tabindex="0" role="region" aria-label="CSS">{content.css}</pre>
  {/if}
</div>

<style>
  pre { padding: 12px 14px; overflow-x: auto; background: var(--soft); font-size: 15px; }
  li { overflow-wrap: anywhere; }
</style>
