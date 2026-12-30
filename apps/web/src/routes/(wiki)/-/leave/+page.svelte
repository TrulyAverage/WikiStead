<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import { ROLE_NAMES } from '#lib/roles.ts'
  import { submit } from '#lib/submit.ts'
  import type { MemberRole } from '@wikistead/core'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const role = $derived(ROLE_NAMES[data.wiki.role as MemberRole].toLowerCase())
</script>

<svelte:head><title>Leave {data.wiki.name}</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>Leave {data.wiki.name}?</h1>
    <p>You lose your role as {role}. {data.wiki.joinPolicy === 'invitation' ? 'To come back you need a new invitation.' : 'If you come back later, you start as a member again.'}</p>
    <Problem result={form} />
    {#if form?.problem?.code === 'last-owner'}
      <a class="button" href="/-/members">Go to members</a>
    {:else}
      <div class="actions">
        <button class="button">Leave wiki</button>
        <a class="button quiet" href="/">Stay</a>
      </div>
    {/if}
  </form>
</div>
