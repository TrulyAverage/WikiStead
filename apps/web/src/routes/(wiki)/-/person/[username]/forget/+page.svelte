<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const { person, accountId } = $derived(data.profile)
</script>

<svelte:head><title>Remove the name {person.name}</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>Remove the name <bdi>{person.name}</bdi></h1>
    <p>What they wrote stays, with “Former author” in place of the name. This is for people who ask for it, and it cannot be undone.</p>
    <p>If the name also stands in the text of a page or in a summary, change or hide that as well.</p>
    <Problem result={form} />
    <input type="hidden" name="accountId" value={accountId}>
    <div class="actions">
      <button class="button">Remove the name</button>
      <a class="button quiet" href="/-/person/{encodeURIComponent(person.username)}">Cancel</a>
    </div>
  </form>
</div>
