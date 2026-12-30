<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
</script>

<svelte:head><title>Make {data.member.username} an owner</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>Make {data.member.username} an owner?</h1>
    <p>Owners can do everything. {data.member.username} could remove you from this wiki, or take your role away. You stay an owner too, until you or another owner changes that.</p>
    <Problem result={form} />
    <input type="hidden" name="account" value={data.member.accountId}>
    <div class="actions">
      <button class="button">Make owner</button>
      <a class="button quiet" href="/-/members">Cancel</a>
    </div>
  </form>
</div>
