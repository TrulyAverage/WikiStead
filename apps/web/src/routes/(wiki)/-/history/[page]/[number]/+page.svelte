<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import When from '#lib/look/When.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import { eventName } from '#lib/page/revisions.ts'
  import Author from '#lib/page/Author.svelte'
  import Summary from '#lib/page/Summary.svelte'
  import { pagePath, toolPath } from '#lib/page-path.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const { page, revision } = $derived(data)
  const current = $derived(revision.number === page.revision)
  const of = (action: string) => (form?.action === action ? form : null)
</script>

<svelte:head>
  <title>Version {revision.number} of {page.title}{data.wiki ? ` – ${data.wiki.name}` : ''}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <Notice>
    <div>
      <p>{current ? 'This is the current version' : 'This is an old version'}, number {revision.number}. {eventName(revision)} by <Author author={revision.author} /> on <When date={revision.at} /> UTC. <Summary {revision} /></p>
      {#if data.images && !current}<p>Its images are shown as they are now.</p>{/if}
      {#if revision.contentHidden}<p>Readers cannot see this version.</p>{/if}
    </div>
    <div class="actions">
      <a class="button quiet" href={pagePath(page)}>Current page</a>
      <a class="button quiet" href={toolPath('history', page)}>History</a>
      {#if revision.number > 1}<a class="button quiet" href={toolPath('compare', page, `?from=${revision.number - 1}&to=${revision.number}`)}>What changed here</a>{/if}
    </div>
  </Notice>
  <article>
    <h1>{revision.title}</h1>
    <PageBody {...data.body} />
    {#if revision.tags.length > 0}<p class="tags">Tags: {revision.tags.join(', ')}</p>{/if}
  </article>

  {#if page.can.edit && !current}
    <form class="narrow stack" method="post" action="?/restore" {@attach submit({ keep: true })}>
      <h2>Restore this version</h2>
      <p>The page gets this text again. Newer versions stay in the history.</p>
      <Problem result={of('restore')} fields={['summary']} />
      {#if revision.contentHidden}
        <p>This version is hidden. It has to be shown again before it can be restored.</p>
      {:else}
        <input type="hidden" name="pageId" value={page.id}>
        <input type="hidden" name="base" value={page.revision}>
        <Field label="Reason" name="reason" maxlength={300} autocomplete="off" />
        <button class="button">Restore this version</button>
      {/if}
    </form>
  {/if}

  {#if page.can.moderate}
    <details open={of('hide') !== null}>
      <summary>Hide from readers</summary>
      <form class="narrow stack" method="post" action="?/hide" {@attach submit()}>
        <p>For private details, insults and the like. Moderators still see what is hidden, and the log keeps your reason.</p>
        <Problem result={of('hide')} fields={['reason']} />
        <input type="hidden" name="pageId" value={page.id}>
        <div>
          <label class="check"><input type="checkbox" name="content" checked={revision.contentHidden}> Hide the text</label>
          <label class="check"><input type="checkbox" name="summary" checked={revision.summaryHidden}> Hide the summary and address</label>
        </div>
        <Field label="Reason" name="reason" result={of('hide')} required maxlength={300} autocomplete="off" />
        <button class="button">Save what is hidden</button>
      </form>
    </details>
  {/if}
</div>

<style>
  .screen { max-width: calc(64rem + 2 * var(--edge)); }
  h1 { margin: 12px 0 24px; padding-bottom: 14px; border-bottom: 1px solid var(--line); }
  .tags { margin-top: 32px; color: var(--faint); }
  form, details { margin-top: 48px; padding-top: 20px; border-top: 1px solid var(--line); }
  details form { margin-top: 0; border-top: 0; }
  summary { cursor: pointer; font-weight: 650; }
</style>
