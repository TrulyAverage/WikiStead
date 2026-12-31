<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const query = $derived(data.next ? `?next=${encodeURIComponent(data.next)}` : '')
</script>

<svelte:head><title>Sign in – WikiStead</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit({ keep: true })}>
    <h1>Sign in</h1>
    {#if data.confirmed}<Notice status><p>Your email address is confirmed. Sign in to continue.</p></Notice>{/if}
    {#if data.changed}<Notice status><p>Your password is changed. Sign in with the new one.</p></Notice>{/if}
    {#if data.deleted}<Notice status><p>Your account is deleted.</p></Notice>{/if}
    <Problem result={form} />
    <Field label="Username or email address" name="login" value={form?.values?.login} autocomplete="username" autocapitalize="none" spellcheck="false" required />
    <Field label="Password" name="password" type="password" autocomplete="current-password" required />
    <div class="actions">
      <button class="button">Sign in</button>
      <a href="/-/forgot">Forgot your password?</a>
    </div>
    <p>No account yet? <a href="/-/sign-up{query}">Create one</a></p>
  </form>
</div>
