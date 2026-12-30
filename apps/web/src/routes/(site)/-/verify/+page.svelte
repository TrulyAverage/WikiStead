<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
</script>

<svelte:head><title>Confirm your email address – WikiStead</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>Confirm your email address</h1>
    <Problem result={form} />
    {#if form?.done}
      <p>The address is confirmed. You are signed in to another account, {data.person?.username}. Sign out to use the new one.</p>
      <a class="button" href="/">Go to the front page</a>
    {:else if form?.problem}
      <p>{data.person ? 'You can have a new link sent from your account.' : 'Sign in to have a new link sent.'}</p>
      <a class="button" href="/-/account">Go to your account</a>
    {:else}
      <p>Continue only if you asked for this account yourself.</p>
      <button class="button">Confirm address</button>
    {/if}
  </form>
</div>
