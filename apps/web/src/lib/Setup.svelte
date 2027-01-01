<script lang="ts">
  /** What a single wiki shows until it exists. */
  let { person }: { person: { username: string; operator: boolean } | null } = $props()
</script>

<svelte:head><title>WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>This wiki is not set up yet</h1>
  {#if person?.operator}
    <p class="actions"><a class="button" href="/-/create">Create the wiki</a> <a class="button quiet" href="/-/restore">Restore it from an archive</a></p>
  {:else}
    <p>Only an operator can create it. If you run this installation, create an account and make it an operator with this command on the server:</p>
    <pre>pnpm operator add {person?.username ?? 'your-username'}</pre>
    {#if !person}<a class="button" href="/-/sign-up">Create an account</a>{/if}
  {/if}
</div>

<style>
  pre { padding: 12px 16px; border: 2px solid var(--ink); overflow-x: auto; }
</style>
