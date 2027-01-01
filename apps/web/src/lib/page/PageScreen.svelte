<script lang="ts">
  import type { License, PageView, WikiView } from '@wikistead/core'
  import type { Snippet } from 'svelte'
  import Day from '#lib/look/Day.svelte'
  import { LICENSE_NAMES } from '#lib/licenses.ts'
  import Notice from '#lib/look/Notice.svelte'
  import { nameOf, pagePath, toolPath } from '#lib/page-path.ts'
  import { submit } from '#lib/submit.ts'
  import PageBody from './PageBody.svelte'

  interface Props {
    page: Omit<PageView, 'document' | 'look'>
    body: { html: string; css: string }
    excerpt: string
    merged?: { names: string[]; from: number; to: number } | null
    wiki: WikiView | null
    /** Shown above and below the page on the home page of a wiki. */
    before?: Snippet
    after?: Snippet
  }
  let { page, body, excerpt, merged = null, wiki, before, after }: Props = $props()

  const own = $derived(page.waiting.find(({ kind }) => kind === 'edit'))
  const move = $derived(page.waiting.find(({ kind }) => kind === 'rename'))
  const home = $derived(pagePath(page) === '/')
  const title = $derived(wiki ? (home ? wiki.name : `${page.title} – ${wiki.name}`) : page.title)
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={home && wiki?.description ? wiki.description : excerpt}>
  <meta property="og:title" content={page.title}>
  <meta property="og:description" content={excerpt}>
  {#if wiki}<meta property="og:site_name" content={wiki.name}>{/if}
</svelte:head>

<div class="screen">
  {#if merged}
    <div class="merged"><Notice status>
      <p>Saved together with changes by {new Intl.ListFormat('en-GB').format(merged.names)}.</p>
      <a href={toolPath('compare', page, `?from=${merged.from}&to=${merged.to}`)}>See what changed</a>
    </Notice></div>
  {/if}
  {#if own || move}
    <div class="own">
      {#if own && page.shown === 'waiting'}
        <Notice>
          <p>Waiting for a moderator. Only you and moderators see this version.</p>
          <div class="actions">
            <a href="?published">See the published version</a>
            <form method="post" action="/-/waiting/{own.id}?/withdraw" {@attach submit()}><button class="button quiet">Withdraw your version</button></form>
          </div>
        </Notice>
      {:else if own}
        <Notice><p>This is what everyone else sees.</p><a href={pagePath(page)}>See your waiting version</a></Notice>
      {/if}
      {#if move?.to}
        <Notice>
          <p>The new address {nameOf(move.to)} waits for a moderator.</p>
          <form method="post" action="/-/waiting/{move.id}?/withdraw" {@attach submit()}><button class="button quiet">Withdraw the new address</button></form>
        </Notice>
      {/if}
    </div>
  {/if}
  {@render before?.()}
  <article>
    <h1>{page.title}</h1>
    <PageBody {...body} />
    <footer>
      {#if page.tags.length > 0}
        <p>Tags: {#each page.tags as tag, index (tag)}{index > 0 ? ', ' : ''}{#if wiki}<a href="/-/tags/{encodeURIComponent(tag)}">{tag}</a>{:else}{tag}{/if}{/each}</p>
      {/if}
      <p>Last changed <Day date={page.changedAt} /> by <bdi>{page.changedBy.name}</bdi></p>
      <p>License: {@render terms(page.licenses[0]!)}</p>
      {#if page.licenses.length > 1}
        <p>Text from other versions: {#each page.licenses.slice(1) as license, index (license)}{index > 0 ? ', ' : ''}{@render terms(license)}{/each}</p>
      {/if}
    </footer>
  </article>
  {@render after?.()}
</div>

{#snippet terms(license: License)}
  {#if LICENSE_NAMES[license].url}<a rel="license" href={LICENSE_NAMES[license].url}>{LICENSE_NAMES[license].name}</a>{:else}{LICENSE_NAMES[license].name}{/if}
{/snippet}

<style>
  .merged, .own { margin-bottom: 28px; }
  .own { display: grid; gap: 12px; }
  h1 { margin-bottom: 24px; padding-bottom: 14px; border-bottom: 1px solid var(--line); }
  footer { margin-top: 48px; padding-top: 14px; border-top: 1px solid var(--line); color: var(--faint); font-size: 15px; }
</style>
