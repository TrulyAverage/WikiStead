<script lang="ts">
  import Comparison from '#lib/page/Comparison.svelte'
  import { pagePath, toolPath } from '#lib/page-path.ts'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()

  const { page, from, to, comparison } = $derived(data)
</script>

<svelte:head>
  <title>Changes to {page.title}{data.wiki ? ` – ${data.wiki.name}` : ''}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>Changes to <a href={pagePath(page)}>{page.title}</a></h1>
  <p>
    From <a href={toolPath('history', page, `/${from}`)}>version {from}</a> to <a href={toolPath('history', page, `/${to}`)}>version {to}</a>.
    <a href={toolPath('history', page)}>Choose others in the history</a>
  </p>

  <Comparison {comparison} />
</div>
