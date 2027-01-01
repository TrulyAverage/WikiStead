<script lang="ts">
  import Notice from '#lib/look/Notice.svelte'
  import { sizeOf } from '#lib/size.ts'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()

  const file = $derived(data.file)
</script>

<svelte:head><title>Save {file.name} as a file – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Save {file.name} as a file</h1>
  <p>You can open the file in any wiki on a website that runs WikiStead. It has the look that readers see now, with its settings, CSS and images.</p>
  {#if file.draft}<Notice><p>Your draft of this theme is not in the file. <a href="/-/themes/{data.id}/publish">Publish it</a> first if it should be.</p></Notice>{/if}
  {#if file.left.length > 0}
    <h2>Images that are left out</h2>
    <ul>
      {#each file.left as { name, state } (name)}
        <li>{name}: {state === 'missing' ? 'this wiki has no such image' : 'not every reader may see it'}</li>
      {/each}
    </ul>
  {/if}
  {#if file.images.length > 0}
    <h2>Images in the file</h2>
    <ul>{#each file.images as name (name)}<li><a href="/-/files/view/{encodeURIComponent(name)}">{name}</a></li>{/each}</ul>
    <p>Together they have {sizeOf(file.bytes)}. Give the file only to others if you may share them.</p>
  {/if}
  <div class="actions">
    <a class="button" href="/-/themes/{data.id}/file/download" download>Save file</a>
    <a class="button quiet" href="/-/themes">All themes</a>
  </div>
</div>

<style>
  ul { padding: 0; list-style: none; }
  li { padding: 8px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  .actions { display: flex; flex-wrap: wrap; gap: 10px; }
</style>
