<script lang="ts">
  import PageList from '#lib/page/PageList.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<svelte:head><title>Pages tagged {data.tag} – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Pages tagged {data.tag}</h1>
  <PageList pages={data.pages} next={data.next && `?after=${encodeURIComponent(data.next)}`} empty="No page has this tag." />
  <p><a href="/-/tags">All tags</a></p>
</div>
