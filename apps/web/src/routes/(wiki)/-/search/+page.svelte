<script lang="ts">
  import type { Marked } from '@wikistead/core'
  import { nameOf, pagePath } from '#lib/page-path.ts'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()

  const asked = $derived(data.text.trim() !== '')
  const address = (page: number) => `/-/search?${new URLSearchParams({ q: data.text, ...(data.category !== undefined && { category: data.category }), ...(page > 1 && { page: String(page) }) })}`
</script>

<svelte:head>
  <title>{asked ? `${data.text.trim()} – Search` : 'Search'} – {data.wiki?.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>Search</h1>
  <form role="search" action="/-/search" class="search">
    <label>Words <input class="input" type="search" name="q" value={data.text} maxlength="200" autocomplete="off"></label>
    {#if data.categories.length > 1 || data.category !== undefined}
      <label>In
        <select class="select" name="category" value={data.category ?? '*'}>
          <option value="*" selected={data.category === undefined}>All categories</option>
          {#each data.categories as { name } (name)}<option value={name} selected={data.category === name}>{name || 'No category'}</option>{/each}
        </select>
      </label>
    {/if}
    <button class="button">Search</button>
  </form>

  {#if asked}
    <p role="status">
      {#if data.total === 0}No page has {data.text.trim().includes(' ') ? 'all of these words' : 'this word'}.
      {:else}{data.total.toLocaleString('en-GB')} {data.total === 1 ? 'page' : 'pages'}{#if data.pages > 1}, part {data.number} of {data.pages}{/if}{/if}
    </p>
    {#if data.suggestion && data.wiki?.can.create}
      <p><a class="button quiet" href={encodeURI(`/-/edit/${nameOf(data.suggestion)}`)}>Create the page {nameOf(data.suggestion)}</a></p>
    {/if}
  {/if}
  <ul>
    {#each data.results as { page, title, excerpt, tags } (page.id)}
      <li>
        <h2><a href={pagePath(page)}>{@render marked(title)}</a>{#if page.category}{' '}<span class="faint">{page.category}</span>{/if}</h2>
        <p>{@render marked(excerpt)}</p>
        {#if tags.length > 0}<p class="faint">Tags: {tags.join(', ')}</p>{/if}
      </li>
    {/each}
  </ul>
  {#if data.pages > 1}
    <nav class="actions" aria-label="More results">
      {#if data.number > 1}<a class="button quiet" href={address(data.number - 1)}>Previous</a>{/if}
      {#if data.number < data.pages}<a class="button quiet" href={address(data.number + 1)}>Next</a>{/if}
    </nav>
  {/if}
</div>

{#snippet marked(parts: Marked[])}{#each parts as { text, match }, index (index)}{#if match}<mark>{text}</mark>{:else}{text}{/if}{/each}{/snippet}

<style>
  .search { display: flex; flex-wrap: wrap; gap: 10px 20px; align-items: center; }
  label { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; max-width: 100%; font-weight: 650; }
  .input { width: 20rem; max-width: 100%; }
  .input, .select { font-weight: 400; }
  ul { padding: 0; list-style: none; }
  li { padding: 16px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  li p { margin-top: 4px; }
  h2 { font-size: 21px; }
  h2 span { font-weight: 400; font-size: 16px; font-stretch: 100%; }
  mark { background: var(--yellow); color: inherit; }
</style>
