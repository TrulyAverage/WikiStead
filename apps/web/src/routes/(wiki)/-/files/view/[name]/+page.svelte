<script lang="ts">
  import { IMAGE_TYPES } from '#lib/edit/images.ts'
  import Problem from '#lib/look/Problem.svelte'
  import When from '#lib/look/When.svelte'
  import Author from '#lib/page/Author.svelte'
  import { FILE_EVENTS } from '#lib/page/revisions.ts'
  import { nameOf, pagePath } from '#lib/page-path.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const { file } = $derived(data)
  const size = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`)
  const of = (action: string) => (form?.action === action ? form : null)
</script>

<svelte:head><title>{file.name}{data.wiki ? ` – ${data.wiki.name}` : ''}</title></svelte:head>

<div class="screen stack">
  <h1>{file.name}</h1>
  <a class="picture" href={file.url}><img src={file.pageUrl} alt={file.description || file.name} width={file.width} height={file.height}></a>
  <p>{file.description || 'This image has no description.'}</p>
  <p class="faint">
    {file.width} × {file.height}, {size(file.bytes)}, added by <Author author={file.uploadedBy} /> on <When date={file.at} /> UTC.
    {#if file.page}Belongs to the page <a href={pagePath(file.page)}>{nameOf(file.page)}</a>.{/if}
  </p>
  <p><a href="/-/report?image={encodeURIComponent(file.name)}">Report this image</a></p>
  <div>
    <p class="label">To show it on a page, write:</p>
    <code>{data.markup}</code>
  </div>

  <h2>Versions</h2>
  <Problem result={of('restore')} />
  <ol>
    {#each data.versions as version, index (version.number)}
      <li>
        <a href={version.url}>Version {version.number}</a>
        <span>{FILE_EVENTS[version.kind]} by <Author author={version.author} /></span>
        <span class="faint"><When date={version.at} /> UTC</span>
        <span class="faint">{version.width} × {version.height}</span>
        {#if file.can.replace && index > 0}
          <form method="post" action="?/restore" {@attach submit()}>
            <input type="hidden" name="fileId" value={file.id}>
            <button class="button link" name="number" value={version.number} aria-label="Show version {version.number} again">Show again</button>
          </form>
        {/if}
      </li>
    {/each}
  </ol>

  {#if file.can.replace}
    <form class="narrow stack" method="post" action="?/replace" enctype="multipart/form-data" {@attach submit()}>
      <h2>Replace</h2>
      <p>Every page that shows this image shows the new one.</p>
      <Problem result={of('replace')} />
      <div>
        <label class="label" for="file">New file</label>
        <input class="input" id="file" name="file" type="file" accept={IMAGE_TYPES} required>
      </div>
      <button class="button">Replace image</button>
    </form>
  {/if}
  {#if file.can.delete}
    <form class="narrow stack" method="post" action="?/delete" {@attach submit()}>
      <h2>Delete</h2>
      <p>Pages that show the image will have a gap. Moderators can bring it back.</p>
      <Problem result={of('delete')} />
      <button class="button" name="fileId" value={file.id}>Delete image</button>
    </form>
  {/if}
</div>

<style>
  .picture { display: block; width: fit-content; max-width: 100%; background: #eef3f3; }
  img { display: block; max-width: 100%; max-height: 70vh; width: auto; height: auto; }
  code { display: block; width: fit-content; max-width: 100%; padding: 8px 12px; background: #eef3f3; overflow-wrap: anywhere; font: 15px/1.5 ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace; }
  h2 { margin-top: 48px; }
  ol { padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 0 20px; padding: 9px 0; border-top: 1px solid var(--line); }
  li > a { font-weight: 650; }
</style>
