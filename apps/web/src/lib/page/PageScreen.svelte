<script lang="ts">
  import type { PageView, WikiView } from '@wikistead/core'
  import type { Snippet } from 'svelte'
  import Day from '#lib/look/Day.svelte'
  import { pagePath, toolPath } from '#lib/page-path.ts'
  import PageBody from './PageBody.svelte'

  interface Props {
    page: Omit<PageView, 'document'>
    body: { html: string; css: string }
    excerpt: string
    wiki: WikiView | null
    /** Shown above and below the page on the home page of a wiki. */
    before?: Snippet
    after?: Snippet
  }
  let { page, body, excerpt, wiki, before, after }: Props = $props()

  const home = $derived(pagePath(page) === '/')
  const more = $derived([
    ...(page.can.rename && !home ? [{ label: 'Rename', tool: 'rename' }] : []),
    ...(page.can.delete && !home ? [{ label: 'Delete', tool: 'delete' }] : []),
    ...(page.can.manage ? [{ label: 'Permissions', tool: 'access' }] : []),
  ])
  const title = $derived(wiki ? (home ? wiki.name : `${page.title} – ${wiki.name}`) : page.title)

  /** Closes the menu when the focus or a click goes elsewhere, or with Escape. */
  function closing(menu: HTMLDetailsElement) {
    const close = (event: Event) => { if (!menu.contains(event.target as Node)) menu.open = false }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !menu.open) return
      menu.open = false
      menu.querySelector('summary')?.focus()
    }
    document.addEventListener('click', close)
    document.addEventListener('focusin', close)
    menu.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('focusin', close)
    }
  }
</script>

<svelte:head>
  <title>{title}</title>
  <meta name="description" content={home && wiki?.description ? wiki.description : excerpt}>
  <meta property="og:title" content={page.title}>
  <meta property="og:description" content={excerpt}>
  {#if wiki}<meta property="og:site_name" content={wiki.name}>{/if}
</svelte:head>

<div class="screen">
  {@render before?.()}
  <article>
    <header>
      <h1>{page.title}</h1>
      <nav aria-label="Page">
        {#if page.can.edit}<a href={toolPath('edit', page)}>Edit</a>{/if}
        <a href={toolPath('history', page)}>History</a>
        {#if more.length > 0}
          <details {@attach closing}>
            <summary>More</summary>
            <ul>{#each more as { label, tool } (tool)}<li><a href={toolPath(tool, page)}>{label}</a></li>{/each}</ul>
          </details>
        {/if}
      </nav>
    </header>
    <PageBody {...body} />
    <footer>
      {#if page.tags.length > 0}
        <p>Tags: {#each page.tags as tag, index (tag)}{index > 0 ? ', ' : ''}{#if wiki}<a href="/-/tags/{encodeURIComponent(tag)}">{tag}</a>{:else}{tag}{/if}{/each}</p>
      {/if}
      <p>Last changed <Day date={page.changedAt} /> by {page.changedBy.name}</p>
    </footer>
  </article>
  {@render after?.()}
</div>

<style>
  .screen { max-width: calc(64rem + 2 * var(--edge)); }
  header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px 32px; margin-bottom: 24px; padding-bottom: 14px; border-bottom: 1px solid var(--line); }
  h1 { flex: 1 1 16rem; min-width: 0; }
  nav { display: flex; gap: 20px; }
  details { position: relative; }
  summary { cursor: pointer; text-decoration: underline; text-underline-offset: .16em; list-style: none; }
  summary::-webkit-details-marker { display: none; }
  summary::after { content: ''; display: inline-block; margin-left: 7px; border: 5px solid transparent; border-top-color: currentcolor; vertical-align: -3px; }
  ul { position: absolute; right: 0; z-index: 2; margin: 8px 0 0; padding: 6px 0; min-width: 10rem; border: 2px solid var(--ink); background: var(--paper); list-style: none; }
  li a { display: block; padding: 8px 16px; text-decoration: none; }
  li a:hover { text-decoration: underline; }
  footer { margin-top: 48px; padding-top: 14px; border-top: 1px solid var(--line); color: var(--faint); font-size: 15px; }
</style>
