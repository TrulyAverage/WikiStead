<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
</script>

<svelte:head><title>Delete {data.label} – {data.wiki?.name}</title></svelte:head>

<form class="screen narrow stack" method="post" {@attach submit()}>
  <h1>Delete {data.label}?</h1>
  {#if data.pages > 0}<p>{data.pages === 1 ? '1 page has' : `${data.pages} pages have`} this element. {data.pages === 1 ? 'It keeps' : 'They keep'} what people filled in and wrote inside, and {data.pages === 1 ? 'shows' : 'show'} it in a plain box.</p>
  {:else}<p>No page has this element.</p>{/if}
  <p>You can bring it back for 30 days from the list of elements.</p>
  <Problem result={form} />
  <div class="actions"><button class="button">Delete element</button><a class="button quiet" href="/-/elements/{data.name}">Cancel</a></div>
</form>
