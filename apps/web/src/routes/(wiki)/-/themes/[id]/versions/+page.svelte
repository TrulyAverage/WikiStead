<script lang="ts">
  import { themeSettings } from '@wikistead/theme'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import When from '#lib/look/When.svelte'
  import Author from '#lib/page/Author.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const MOST = 6
  function changed(names: string[]): string {
    const labels = names.slice(0, MOST).map((name) => themeSettings[name]!.label)
    return new Intl.ListFormat('en-GB').format(names.length > MOST ? [...labels, `${names.length - MOST} more`] : labels)
  }
</script>

<svelte:head><title>Versions of {data.theme.name} – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Versions of <a href="/-/themes/{data.theme.id}">{data.theme.name}</a></h1>
  {#if data.published}<Notice status><p>Version {data.theme.number} is published. Readers see it from the next page they open.</p></Notice>{/if}
  <Problem result={form} />
  <ol aria-label="Versions">
    {#each data.versions as version (version.id)}
      <li>
        <div>
          <p><a href="/-/themes/{data.theme.id}/versions/{version.number}">Version {version.number}</a>{#if version.author}{' '}by <Author author={version.author} />{/if}{#if version.number === data.theme.number}, which readers see now{/if}</p>
          <p class="more"><span class="faint"><When date={version.at} /> UTC</span>{#if version.note}<span>{version.note}</span>{/if}</p>
          {#if version.changed.length > 0}<p class="more">Changed: {changed(version.changed)}</p>{/if}
        </div>
        {#if version.number !== data.theme.number}
          <form method="post" {@attach submit()}>
            <input type="hidden" name="number" value={version.number}>
            <button class="button quiet">Bring back<span class="hidden"> version {version.number}</span></button>
          </form>
        {/if}
      </li>
    {/each}
  </ol>
  {#if data.more}<a class="button quiet" href="?before={data.versions.at(-1)!.number}">Older versions</a>{/if}
</div>

<style>
  ol { padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 10px 20px; align-items: center; justify-content: space-between; padding: 13px 0; border-top: 1px solid var(--line); }
  li > div { flex: 1 1 16rem; min-width: 0; overflow-wrap: anywhere; }
  li p:first-child > a:first-child { font-weight: 650; }
  .more { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 16px; }
</style>
