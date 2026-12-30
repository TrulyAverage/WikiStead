<script lang="ts">
  import { page } from '$app/state'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const next = $derived(encodeURIComponent(page.url.pathname + page.url.search))
</script>

<svelte:head><title>Invitation – WikiStead</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>Join {data.invitation.wikiName}</h1>
    <p>{data.invitation.invitedBy} invites you to become a member of this wiki.</p>
    <Problem result={form} />
    {#if data.person}
      <button class="button">Accept invitation</button>
    {:else}
      <p>You need an account to accept.</p>
      <div class="actions">
        <a class="button" href="/-/sign-up?next={next}">Create an account</a>
        <a class="button quiet" href="/-/sign-in?next={next}">Sign in</a>
      </div>
    {/if}
  </form>
</div>
