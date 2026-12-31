<script lang="ts">
  import PageList from '#lib/page/PageList.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()

  const total = $derived(data.categories.reduce((sum, { pages }) => sum + pages, 0))
  const heading = $derived(data.category === undefined ? 'Pages' : data.category === '' ? 'Pages without a category' : `Pages in ${data.category}`)
  const address = (category: string | undefined, after?: string) => {
    const query = new URLSearchParams({ ...(category === undefined ? {} : { category }), ...(after ? { after } : {}) })
    return `/-/pages${query.size > 0 ? `?${query}` : ''}`
  }
</script>

<svelte:head><title>{heading} – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>{heading}</h1>
  <div class="actions">
    {#if data.wiki?.can.create}<a class="button" href="/-/edit">Write a new page</a>{/if}
    <a class="button quiet" href="/-/tags">Tags</a>
    <a class="button quiet" href="/-/files">Images</a>
    {#if data.wiki?.can.delete}<a class="button quiet" href="/-/deleted">Deleted pages</a>{/if}
    {#if data.category && data.wiki?.can.manage}<a class="button quiet" href="/-/access?category={encodeURIComponent(data.category)}">Permissions</a>{/if}
  </div>
  {#if data.categories.length > 1 || data.category !== undefined}
    <nav aria-label="Categories">
      <a href={address(undefined)} aria-current={data.category === undefined ? 'page' : undefined}>All <span>{total}</span></a>
      {#each data.categories as { name, pages } (name)}
        <a href={address(name)} aria-current={data.category === name ? 'page' : undefined}>{name || 'No category'} <span>{pages}</span></a>
      {/each}
    </nav>
  {/if}
  <PageList pages={data.pages} next={data.next && address(data.category, data.next)} empty="There are no pages here." />
</div>

<style>
  nav { display: flex; flex-wrap: wrap; gap: 8px 22px; }
  nav a[aria-current] { font-weight: 700; text-decoration-thickness: 3px; }
  nav span { color: var(--faint); font-weight: 400; }
</style>
