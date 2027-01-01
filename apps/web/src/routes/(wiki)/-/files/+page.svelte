<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const heading = $derived(data.deleted ? 'Deleted images' : 'Images')
</script>

<svelte:head><title>{heading} – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>{heading}</h1>
  <div class="actions">
    {#if data.deleted}
      <a class="button quiet" href="/-/files">Images</a>
    {:else}
      {#if data.wiki?.can.upload}<a class="button" href="/-/upload">Add an image</a>{/if}
      {#if data.wiki?.can.delete}<a class="button quiet" href="/-/files?deleted">Deleted images</a>{/if}
    {/if}
  </div>
  <Problem result={form} />
  {#if data.files.length === 0}
    <p>{data.deleted ? 'There are no deleted images.' : 'There are no images yet.'}</p>
  {:else}
    <ul>
      {#each data.files as file (file.id)}
        <li>
          <img src={file.pageUrl} alt="" width={file.width} height={file.height} loading="lazy">
          {#if data.deleted}
            <p>{file.name}</p>
            <form method="post" action="?/undelete&deleted" {@attach submit()}>
              <button class="button link" name="fileId" value={file.id} aria-label="Bring back {file.name}">Bring back</button>
            </form>
          {:else}
            <p><a href="/-/files/view/{encodeURIComponent(file.name)}">{file.name}</a></p>
            <p class="help">{file.description || 'No description'}</p>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
  {#if data.next}<a class="button quiet" href="?{data.deleted ? 'deleted&' : ''}after={encodeURIComponent(data.next)}">More images</a>{/if}
</div>

<style>
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 13rem), 1fr)); gap: 28px 24px; padding: 0; list-style: none; }
  li { min-width: 0; }
  img { display: block; width: 100%; height: 10rem; margin-bottom: 8px; object-fit: contain; background: var(--soft); }
  a:not(.button) { font-weight: 650; }
</style>
