<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import When from '#lib/look/When.svelte'
  import ChangeList from '#lib/page/ChangeList.svelte'
  import { ROLE_NAMES } from '#lib/roles.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()

  const { profile } = $derived(data)
  const { person, block, standing } = $derived(profile)
  const name = $derived(encodeURIComponent(person.username))
</script>

<svelte:head>
  <title>{person.name} – {data.wiki?.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1><bdi>{person.name}</bdi></h1>
  <p>
    {#if profile.role}{ROLE_NAMES[profile.role]} since <Day date={profile.joinedAt!} />.
    {:else if person.imported}{person.deleted ? 'The name of this author was removed.' : 'This author came here with the archive from which this wiki was restored.'} The name does not belong to an account here.
    {:else if person.deleted}This account no longer exists. What the person wrote stays.
    {:else}Not a member of this wiki.{/if}
    {#if standing?.waits}A moderator checks their changes until {standing.needed} are approved. So far it is {standing.approved}.{/if}
  </p>
  {#if block}
    <Notice>
      <p>Blocked by {block.by}{#if block.until}{' '}until <Day date={block.until} />{:else}{' '}permanently{/if}. Reason: {block.reason}</p>
      {#if profile.mayModerate}
        <form method="post" action="/-/person/{name}/block?/unblock" {@attach submit()}>
          <input type="hidden" name="accountId" value={profile.accountId}>
          <button class="button quiet">Lift the block</button>
        </form>
      {/if}
    </Notice>
  {/if}
  {#if profile.mayModerate}
    <p class="actions">
      <a class="button quiet" href="/-/revert/{name}">Revert changes</a>
      {#if !person.deleted && !person.imported}<a class="button quiet" href="/-/person/{name}/block">{block ? 'Change the block' : 'Block'}</a>{/if}
    </p>
  {/if}

  {#if profile.mayForget}<p><a href="/-/person/{name}/forget">Remove this name</a></p>{/if}

  {#if profile.reverts.length > 0}
    <h2>Reverts</h2>
    <ul>
      {#each profile.reverts as revert (revert.id)}
        <li><a href="/-/revert/done/{revert.id}">Reverted by {revert.by.name} on <When date={revert.at} /> UTC</a>{#if revert.undone}{' '}and undone by {revert.undone.by.name}{/if}</li>
      {/each}
    </ul>
  {/if}

  <h2>Latest changes</h2>
  {#if data.changes.length === 0}<p>There are none you can see.</p>{/if}
  <ChangeList changes={data.changes} />
  {#if data.more}<a class="button quiet" href="/-/changes?person={name}">All changes</a>{/if}
  {#if !person.deleted && data.person?.username !== person.username}<p><a href="/-/report?person={name}">Report this person</a></p>{/if}
</div>

<style>
  ul { padding: 0; list-style: none; }
  li { padding: 8px 0; border-top: 1px solid var(--line); }
</style>
