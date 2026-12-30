<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import { ROLE_NAMES } from '#lib/roles.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
</script>

<svelte:head><title>Remove {data.member.username}</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>Remove {data.member.username}?</h1>
    <p>They lose their role as {ROLE_NAMES[data.member.role].toLowerCase()} and everything only members can do, starting now. Invitations they sent stop working.</p>
    <Problem result={form} />
    <input type="hidden" name="account" value={data.member.accountId}>
    <div class="actions">
      <button class="button">Remove member</button>
      <a class="button quiet" href="/-/members">Cancel</a>
    </div>
  </form>
</div>
