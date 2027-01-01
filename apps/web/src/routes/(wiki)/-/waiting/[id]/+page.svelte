<script lang="ts">
  import Differences from '#lib/edit/Differences.svelte'
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import When from '#lib/look/When.svelte'
  import Author from '#lib/page/Author.svelte'
  import Comparison from '#lib/page/Comparison.svelte'
  import Canvas from '#lib/look/Canvas.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import Readers from '#lib/page/Readers.svelte'
  import { waitingName } from '#lib/page/revisions.ts'
  import { nameOf, pagePath } from '#lib/page-path.ts'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const { change, body, conflict } = $derived(data)
  const waits = $derived(change.status === 'waiting')
  const isImage = $derived(change.kind === 'upload' || change.kind === 'replace')
  const conflicts = $derived(conflict ? conflict.parts.flatMap(({ kind }, index) => (kind === 'conflict' ? [index] : [])) : [])
  const author = $derived(change.author.name)
  /** Where the author goes on with a declined change. */
  const again = $derived(change.kind === 'create' || change.kind === 'edit' ? encodeURI(`/-/edit/${nameOf(change.to ?? change.page!)}`) + (waits ? '' : `?declined=${change.id}`) : null)
</script>

<svelte:head>
  <title>{change.title}, {waitingName(change)}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  {#if data.done}<Notice status><p>{data.done === 'approved' ? 'Approved.' : 'Declined.'} This is the next change.</p></Notice>{/if}
  <h1>{change.title}</h1>
  <p>
    {waitingName(change)} by <Author author={change.author} />, <When date={change.at} /> UTC.
    {#if change.page}For the page <a href={pagePath(change.page)}>{nameOf(change.page)}</a>.{:else if change.to}At the address {nameOf(change.to)}.{/if}
    {#if change.summary}They wrote: {change.summary}{/if}
  </p>
  {#if change.own}
    <Notice>
      {#if waits}<p>Waiting for a moderator. Only you and moderators see this version.</p>
      {:else}<p>{change.reason ? `A moderator declined this: ${change.reason}` : 'A moderator declined this without a reason.'}</p>{/if}
      <div class="actions">
        {#if again}<a class="button" href={again}>{waits ? 'Edit' : 'Edit and send again'}</a>{/if}
        <form method="post" action="?/withdraw" {@attach submit()}><button class="button quiet">{waits ? 'Withdraw' : 'Delete'}</button></form>
      </div>
    </Notice>
  {:else if !waits}
    <Notice><p>{change.reason ? `Declined: ${change.reason}` : 'Declined without a reason.'}</p></Notice>
  {/if}
  <Problem {result} fields={['reason', 'viewers']} />

  {#if change.images.length > 0}
    <section class="stack">
      {#if !isImage}<h2>Images that wait as well</h2><p>They are on this page. Approving the page approves them, too.</p>{/if}
      {#each change.images as image (image.id)}
        <figure>
          <div class="versions">
            {#if image.replaces}<div><p class="label">Now</p><img src={image.replaces} alt="What {image.name} shows now"></div>{/if}
            <div>{#if image.replaces}<p class="label">New</p>{/if}<img src={image.url} alt={image.description || `What ${author} uploaded as ${image.name}`} width={image.width} height={image.height}></div>
          </div>
          <figcaption>{image.name}, {image.width} × {image.height} pixels. {image.description ? `Description: ${image.description}` : 'It has no description.'}</figcaption>
        </figure>
      {/each}
    </section>
  {/if}

  {#if change.comparison}
    <section class="stack"><h2>{conflict ? 'What else changes' : 'What changes'}</h2>{#if conflict}<p>Approving takes these changes, whatever you choose below.</p>{/if}<Comparison comparison={change.comparison} /></section>
  {/if}
  {#if body}
    <section>
      <h2>How the page would look</h2>
      <div class="page"><Canvas><PageBody {...body} /></Canvas></div>
      {#if data.tags.length > 0}<p>Tags: {data.tags.join(', ')}</p>{/if}
    </section>
  {/if}

  {#if change.mayDecide}
    <form class="stack" method="post" action="?/approve" {@attach submit({ keep: true })}>
      <input type="hidden" name="version" value={change.version}>
      {#each change.images as image (image.id)}<input type="hidden" name="image" value="{image.id}:{image.version}">{/each}
      {#if conflict}
        <h2>The page changed in the same place</h2>
        <p>Choose what to keep. The new version of the page belongs to {author} either way.</p>
        <input type="hidden" name="revision" value={conflict.revision}>
        <input type="hidden" name="conflicts" value={conflicts.join(',')}>
        <Differences {conflict} mine={{ heading: `Change by ${author}`, keep: 'Take the change', removed: `Nothing. ${author} removed it.` }}
          theirs={{ heading: 'The page now', keep: 'Leave the page as it is', removed: 'Nothing. It is no longer on the page.' }} />
      {/if}
      {#if change.viewers}
        <Readers result={{ action: 'approve', problem: { code: 'viewers-change', message: '', field: 'viewers', details: { ...change.viewers } } }} action="Approve" />
      {:else}
        <button class="button">Approve</button>
      {/if}
    </form>
    <form class="narrow stack" method="post" action="?/decline" {@attach submit({ keep: true })}>
      <input type="hidden" name="version" value={change.version}>
      <Field label="Reason (optional)" name="reason" value={result?.values?.reason ?? ''} {result} maxlength={300} autocomplete="off" help="{author} and other moderators see it." />
      <button class="button quiet">Decline</button>
    </form>
  {:else if waits && data.wiki?.can.moderate}
    <p>You may not make this change yourself, so someone with more rights has to decide about it.</p>
  {/if}
</div>

<style>
  .screen { max-width: calc(64rem + 2 * var(--edge)); }
  figure { margin: 20px 0 0; }
  figcaption { margin-top: 8px; overflow-wrap: anywhere; }
  .versions { display: flex; flex-wrap: wrap; gap: 20px 32px; }
  .versions > div { max-width: 100%; }
  img { display: block; max-width: 100%; height: auto; }
  .page { margin: 16px 0; padding: 20px; border: 2px solid var(--line); }
  section > h2 { margin-bottom: 0; }
  form { margin-top: 32px; }
</style>
