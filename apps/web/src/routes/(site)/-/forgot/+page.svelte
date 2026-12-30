<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { form }: PageProps = $props()
</script>

<svelte:head><title>Choose a new password – WikiStead</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>Choose a new password</h1>
    {#if form?.done}
      <Notice status><p>If an account uses {form.done.email}, a mail with a link is on its way. The link works for one hour.</p></Notice>
      <p>Nothing arrived? Look in your spam folder, or try the address you signed up with.</p>
    {/if}
    <Problem result={form} fields={['email']} />
    <Field label="Email address" name="email" type="email" value={form?.values?.email} result={form} autocomplete="email" required />
    <button class="button">Send me a link</button>
  </form>
</div>
