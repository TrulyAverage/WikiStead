<script lang="ts">
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import When from '#lib/look/When.svelte'
  import Author from '#lib/page/Author.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const address = $derived(`/-/elements/${data.element.name}`)
</script>

<svelte:head><title>Versions of {data.element.label} – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Versions of <a href={address}>{data.element.label}</a></h1>
  {#if data.published}<Notice status><p>Version {data.element.number} is published. {data.pages === 0 ? 'People can now use it on pages.' : `${data.pages === 1 ? '1 page shows' : `${data.pages} pages show`} it now.`}</p></Notice>{/if}
  <Problem result={form} />
  <ol aria-label="Versions">
    {#each data.versions as version (version.number)}
      <li>
        <div>
          <p><a href="{address}/versions/{version.number}">Version {version.number}</a>{#if version.author}{' '}by <Author author={version.author} />{/if}{#if version.number === data.element.number}, which readers see now{/if}</p>
          <p class="more"><span class="faint"><When date={version.at} /> UTC</span>{#if version.note}<span>{version.note}</span>{/if}</p>
        </div>
        {#if version.number !== data.element.number}
          <form method="post" {@attach submit()}>
            <input type="hidden" name="number" value={version.number}>
            <button class="button quiet">Bring back{' '}<span class="hidden">version {version.number}</span></button>
          </form>
        {/if}
      </li>
    {/each}
  </ol>
  <div class="actions">
    {#if data.more}<a class="button quiet" href="?before={data.versions.at(-1)!.number}">Older versions</a>{/if}
    <a class="button quiet" href="/-/elements">All elements</a>
  </div>
</div>

<style>
  ol { padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 10px 20px; align-items: center; justify-content: space-between; padding: 13px 0; border-top: 1px solid var(--line); }
  li > div { flex: 1 1 16rem; min-width: 0; overflow-wrap: anywhere; }
  li p { margin: 0; }
  li p:first-child > a:first-child { font-weight: 650; }
  .more { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 16px; }
</style>
