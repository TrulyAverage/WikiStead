<script lang="ts">
  import type { ReportGroup } from '@wikistead/core'
  import When from '#lib/look/When.svelte'
  import Author from '#lib/page/Author.svelte'
  import { submit } from '#lib/submit.ts'

  interface Props {
    groups: ReportGroup[]
    /** Where a report leads. */
    href(about: ReportGroup['about']): string
    /** Whether people have a profile here. */
    profiles?: boolean
  }
  let { groups, href, profiles = true }: Props = $props()

  const KINDS = { page: 'Page', file: 'Image', person: 'Person', wiki: 'Wiki' }
</script>

<ul class="groups">
  {#each groups as { about, reports, total, settled } (`${about.id} ${settled?.at.getTime()}`)}
    <li>
      <h2><a href={href(about)}>{about.name}</a> <span class="kind">{KINDS[about.kind]}{about.deleted && about.kind !== 'person' ? ', deleted' : ''}</span></h2>
      <ul>
        {#each reports as report (report.id)}
          <li>
            <p class="text">{report.text}</p>
            <p class="faint">{#if !report.by}A visitor{:else if profiles}<Author author={report.by} />{:else}{report.by.name}{/if}, <When date={report.at} /> UTC</p>
          </li>
        {/each}
      </ul>
      {#if total > reports.length}<p>And {total - reports.length} more.</p>{/if}
      {#if settled}
        <p class="faint">Settled by {settled.by} on <When date={settled.at} /> UTC.{settled.note ? ` ${settled.note}` : ''}</p>
      {:else}
        <form method="post" action="?/settle" {@attach submit()}>
          {#each reports as { id } (id)}<input type="hidden" name="report" value={id}>{/each}
          <label>Note (optional) <input class="input" name="note" maxlength="300" autocomplete="off"></label>
          <button class="button" aria-label="Settle {total === 1 ? 'the report' : 'the reports'} about {about.name}">Settle</button>
        </form>
      {/if}
    </li>
  {/each}
</ul>

<style>
  ul { padding: 0; list-style: none; }
  .groups > li { padding: 22px 0 26px; border-top: 2px solid var(--ink); }
  h2 { font-size: 21px; }
  .kind { margin-left: 8px; color: var(--faint); font-weight: 400; font-size: 16px; font-stretch: 100%; }
  li li { padding: 10px 0; }
  li li + li { border-top: 1px solid var(--line); }
  .text { white-space: pre-line; }
  form { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; margin-top: 10px; }
  label { flex: 0 1 24rem; min-width: 0; }
</style>
