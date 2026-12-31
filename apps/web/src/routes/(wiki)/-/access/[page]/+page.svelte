<script lang="ts">
  import AccessForm from '#lib/page/AccessForm.svelte'
  import { pagePath } from '#lib/page-path.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
</script>

<svelte:head><title>Permissions of {data.page.title}</title></svelte:head>

<div class="screen">
  <AccessForm rules={data.rules} before={data.before} result={form} about="Whoever can read the page can also read its whole history.">
    <h1>Permissions of <a href={pagePath(data.page)}>{data.page.title}</a></h1>
    <p>
      Rules made here only apply to this page.
      {#if data.page.category}<a href="/-/access?category={encodeURIComponent(data.page.category)}">Permissions of the category {data.page.category}</a>{/if}
    </p>
    <input type="hidden" name="pageId" value={data.page.id}>
  </AccessForm>
</div>
