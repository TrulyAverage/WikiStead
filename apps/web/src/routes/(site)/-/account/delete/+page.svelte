<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
</script>

<svelte:head><title>Delete your account – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>Delete your account</h1>
  {#if data.wikis.length > 0}
    <p>You are the only owner of these wikis. Make someone else an owner on their members screen first, or delete the wiki under <a href="/-/account">your wikis</a>:</p>
    <ul>{#each data.wikis as wiki (wiki.url)}<li><a href={wiki.url}>{wiki.name}</a></li>{/each}</ul>
    <a class="button quiet" href="/-/account">Back to your account</a>
  {:else}
    <h2>What is deleted</h2>
    <p>Your email address, your password, your membership in every wiki, your requests to join, and the invitations you sent. You are signed out everywhere.</p>
    <h2>What stays</h2>
    <p>Pages, edits and images you added stay in their wikis, with "Deleted account" as the author. Your name also stays wherever people wrote it into a text. Nobody else can take the name {data.username}.</p>
    <p>The network addresses you used your account from stay for up to 90 days, so that the people who run this website can recognize someone who comes back after breaking the rules. Nobody else sees them.</p>
    <p>This cannot be undone.</p>
    <form class="narrow stack" method="post" {@attach submit()}>
      <Problem result={form} fields={['current']} />
      <Field label="Your password" name="current" type="password" result={form} autocomplete="current-password" required />
      <div class="actions">
        <button class="button">Delete account</button>
        <a class="button quiet" href="/-/account">Cancel</a>
      </div>
    </form>
  {/if}
</div>

<style>
  .stack > h2:not(:first-child) { margin-top: 32px; }
  form { margin-top: 32px; }
</style>
