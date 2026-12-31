<script lang="ts">
  import When from '#lib/look/When.svelte'
  import { eventName } from '#lib/page/revisions.ts'
  import Author from '#lib/page/Author.svelte'
  import Summary from '#lib/page/Summary.svelte'
  import { pagePath, toolPath } from '#lib/page-path.ts'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<svelte:head>
  <title>History of {data.page.title}{data.wiki ? ` – ${data.wiki.name}` : ''}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>History of <a href={pagePath(data.page)}>{data.page.title}</a></h1>
  <form action={toolPath('compare', data.page)}>
    {#if data.revisions.length > 1}
      <div class="bar"><p>Choose two versions to see what changed.</p><button class="button">Compare</button></div>
    {/if}
    <ol aria-label="Versions">
      {#each data.revisions as revision, index (revision.id)}
        <li>
          {#if data.revisions.length > 1}
            <span class="choices">
              <input type="radio" name="from" value={revision.number} checked={index === 1} aria-label="Compare from version {revision.number}">
              <input type="radio" name="to" value={revision.number} checked={index === 0} aria-label="Compare to version {revision.number}">
            </span>
          {/if}
          <div>
            <p><a href={toolPath('history', data.page, `/${revision.number}`)}>Version {revision.number}</a> {eventName(revision)} by <Author author={revision.author} /></p>
            <p class="more"><span class="faint"><When date={revision.at} /> UTC</span> <Summary {revision} /></p>
          </div>
        </li>
      {/each}
    </ol>
  </form>
  {#if data.more}<a class="button quiet" href="?before={data.revisions.at(-1)!.number}">Older versions</a>{/if}
</div>

<style>
  .bar { display: flex; flex-wrap: wrap; gap: 10px 24px; align-items: center; margin-bottom: 18px; }
  ol { padding: 0; list-style: none; }
  li { display: flex; gap: 20px; padding: 11px 0; border-top: 1px solid var(--line); }
  li > div { min-width: 0; }
  li p:first-child > a:first-child { font-weight: 650; margin-right: 8px; }
  .choices { display: flex; gap: 14px; padding-top: 4px; }
  input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: var(--red); }
  .more { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 16px; }
</style>
