<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { pagePath } from '#lib/page-path.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
</script>

<svelte:head><title>Delete {data.page.title}</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>Delete {data.page.title}?</h1>
    <p>Readers can no longer open the page or its history. You can bring it back from the list of deleted pages. Images uploaded for this page are hidden with it, also where other pages show them.</p>
    <Problem result={form} fields={['summary']} />
    <input type="hidden" name="pageId" value={data.page.id}>
    <Field label="Reason" name="summary" value={form?.values?.summary ?? ''} result={form} maxlength={300} autocomplete="off" />
    <div class="actions">
      <button class="button">Delete page</button>
      <a class="button quiet" href={pagePath(data.page)}>Cancel</a>
    </div>
  </form>
</div>
