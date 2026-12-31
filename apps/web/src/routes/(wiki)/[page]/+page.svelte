<script lang="ts">
  import PageScreen from '#lib/page/PageScreen.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

<PageScreen page={data.page} body={data.body} excerpt={data.excerpt} merged={data.merged} wiki={data.wiki} />
