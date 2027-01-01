<script lang="ts">
  import { page } from '$app/state'
  import Day from '#lib/look/Day.svelte'
  import { submit } from '#lib/submit.ts'

  const error = $derived(page.error)
  const data = $derived(page.data)
  const nowhere = $derived(data.place === 'nowhere')
  const joinPolicy = $derived(error?.details?.joinPolicy)
  const here = $derived(encodeURIComponent(page.url.pathname + page.url.search))
  const title = $derived(
    nowhere ? 'There is no wiki here yet'
    : error?.code === 'private' ? 'This wiki is private'
    : error?.code === 'blocked' ? 'You are blocked on this wiki'
    : error?.code === 'wiki-suspended' ? 'This wiki is suspended'
    : error?.code === 'wiki-deleted' ? 'This wiki was deleted'
    : error?.code === 'wiki-restoring' ? 'This wiki is still being restored'
    : error?.code === 'wiki-pending' ? 'This wiki is waiting for approval'
    : error?.code === 'no-page' ? 'There is no page at this address yet'
    : page.status === 404 ? 'There is nothing at this address'
    : page.status >= 500 ? 'Something went wrong'
    : 'This is not possible',
  )
</script>

<svelte:head><title>{title}</title></svelte:head>

<div class="screen stack">
  <h1>{title}</h1>
  {#if nowhere}
    <p>The address <b>{data.address}</b> is free, as long as it follows the rules for addresses.</p>
    <a class="button" href="{data.siteUrl}/-/create?address={data.address}">Create a wiki here</a>
  {:else if error?.code === 'private'}
    {#if error.details?.member}
      <p>You are a member, but its admins changed who can read it. Your role does not let you read it any more.</p>
    {:else if error.details?.requested}
      <p>You asked to join. You get access as soon as one of its moderators accepts.</p>
    {:else if joinPolicy === 'invitation'}
      <p>{data.person ? 'Ask one of its members for an invitation.' : 'Sign in, or ask one of its members for an invitation.'}</p>
    {:else}
      <p>{data.person ? 'You can ask to join it.' : 'Sign in to read it or to ask to join.'}</p>
    {/if}
    {#if !data.person}
      <a class="button" href={data.place === 'wiki' ? `/-/enter?to=${here}` : `/-/sign-in?next=${here}`}>Sign in</a>
    {:else if error.details?.member}
      <a class="button quiet" href="/-/leave">Leave this wiki</a>
    {:else if joinPolicy === 'request' && !error.details?.requested}
      <a class="button" href="/-/join">Ask to join</a>
    {:else if joinPolicy === 'automatic'}
      <form method="post" action="/-/join" {@attach submit()}><button class="button">Join this wiki</button></form>
    {/if}
  {:else if error?.code === 'wiki-pending'}
    <p>The people who run this installation check new wikis before they open. Come back later.</p>
  {:else if error?.code === 'wiki-suspended'}
    <p>{error.details?.reason ? `The people who run this website suspended it. Reason: ${error.details.reason}` : 'The people who run this website suspended it.'}</p>
  {:else if error?.code === 'wiki-deleted'}
    {#if error.details?.until}
      <p>
        {error.details.reason ? `The people who run this website deleted it. Reason: ${error.details.reason}` : 'One of its owners deleted it.'}
        {' '}It is removed for good on <Day date={new Date(error.details.until as string)} />.
        {#if !error.details.reason}Until then an owner can bring it back.{/if}
      </p>
      <a class="button quiet" href="{data.siteUrl}/-/account">Your wikis</a>
    {:else}
      <p>Nobody can read it any more.</p>
    {/if}
  {:else if error?.code === 'wiki-restoring'}
    <p>Come back in a few minutes.</p>
  {:else if error?.code === 'blocked'}
    <p>{error.message}</p>
    <a class="button quiet" href="/-/report">Report this wiki</a>
  {:else if error?.code === 'no-page'}
    {#if error.details?.mayCreate}
      <a class="button" href={encodeURI(`/-/edit/${error.details.page}`)}>Create this page</a>
    {:else}
      <a class="button" href="/">Go to the front page</a>
    {/if}
  {:else if page.status >= 500}
    <p>This is a fault on our side. Try again in a moment.</p>
    {#if error?.reference}<p>If it happens again, tell the people who run this installation. Reference: {error.reference}</p>{/if}
    <a class="button" href="/">Go to the front page</a>
  {:else}
    {#if page.status !== 404}<p>{error?.message}</p>{/if}
    <a class="button" href="/">Go to the front page</a>
  {/if}
</div>
