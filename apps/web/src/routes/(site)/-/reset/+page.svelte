<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { form }: PageProps = $props()
</script>

<svelte:head><title>Choose a new password – WikiStead</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>Choose a new password</h1>
    <Problem result={form} fields={['password']} />
    {#if form?.problem?.code === 'link-expired'}
      <a class="button" href="/-/forgot">Ask for a new link</a>
    {:else}
      <p>This also signs you out on every device.</p>
      <Field label="New password" name="password" type="password" result={form} help="At least 10 characters. A few unrelated words work well."
        autocomplete="new-password" required minlength={10} maxlength={200} />
      <button class="button">Save password</button>
    {/if}
  </form>
</div>
