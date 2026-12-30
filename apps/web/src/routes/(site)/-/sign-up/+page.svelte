<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const query = $derived(data.next ? `?next=${encodeURIComponent(data.next)}` : '')
</script>

<svelte:head><title>Create an account – WikiStead</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit({ keep: true })}>
    <h1>Create an account</h1>
    <p>One account works on every wiki here.</p>
    <Problem result={form} fields={['username', 'email', 'password']} />
    <Field label="Username" name="username" value={form?.values?.username} result={form} help="Shown next to everything you do. Letters a to z, digits and hyphens."
      autocomplete="username" autocapitalize="none" spellcheck="false" required minlength={3} maxlength={30} />
    <Field label="Email address" name="email" type="email" value={form?.values?.email} result={form} help="We send a link to confirm it. Nobody else sees it."
      autocomplete="email" required />
    <Field label="Password" name="password" type="password" result={form} help="At least 10 characters. A few unrelated words work well."
      autocomplete="new-password" required minlength={10} maxlength={200} />
    <button class="button">Create account</button>
    <p>Already have an account? <a href="/-/sign-in{query}">Sign in</a></p>
  </form>
</div>
