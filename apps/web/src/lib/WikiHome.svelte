<script lang="ts">
  import type { WikiView } from '@wikistead/core'
  import Notice from '#lib/look/Notice.svelte'
  import { submit } from '#lib/submit.ts'

  let { wiki, signIn, signedIn }: { wiki: WikiView; signIn: string; signedIn: boolean } = $props()
</script>

<svelte:head>
  <title>{wiki.name}</title>
  {#if wiki.description}<meta name="description" content={wiki.description}>{/if}
</svelte:head>

<div class="screen stack">
  {#if wiki.status === 'pending'}
    <Notice><p>This wiki is waiting for approval. Until then only you can see it.</p></Notice>
  {/if}
  <h1 class="lettering {wiki.lettering}">{wiki.name}</h1>
  {#if wiki.description}<p class="description">{wiki.description}</p>{/if}
  <p>Pages are not available yet. For now you can gather members and choose settings.</p>

  {#if wiki.member}
    <form class="actions" method="get" action="/-/leave"><button class="button quiet">Leave this wiki</button></form>
  {:else if wiki.requested}
    <p>You asked to join. One of its moderators will answer.</p>
  {:else if wiki.joinPolicy === 'invitation'}
    <p>To take part, ask one of its members for an invitation.</p>
  {:else if !signedIn}
    <a class="button" href={signIn}>Sign in to join</a>
  {:else if wiki.joinPolicy === 'request'}
    <a class="button" href="/-/join">Ask to join</a>
  {:else}
    <form method="post" action="/-/join" {@attach submit()}><button class="button">Join this wiki</button></form>
  {/if}
</div>

<style>
  h1 { font-size: clamp(36px, 7vw, 76px); }
  .description { font-size: 20px; }
</style>
