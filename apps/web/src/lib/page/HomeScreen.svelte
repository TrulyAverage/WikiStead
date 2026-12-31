<script lang="ts">
  import type { License, PageView, WikiView } from '@wikistead/core'
  import Notice from '#lib/look/Notice.svelte'
  import { submit } from '#lib/submit.ts'
  import PageScreen from './PageScreen.svelte'

  interface Props {
    page: Omit<PageView, 'document'>
    body: { html: string; css: string }
    excerpt: string
    license: License
    merged?: { names: string[]; from: number; to: number } | null
    wiki: WikiView | null
    signIn: string
    signedIn: boolean
  }
  let { signIn, signedIn, ...page }: Props = $props()
  const wiki = $derived(page.wiki)
</script>

<PageScreen {...page}>
  {#snippet before()}
    {#if wiki && (wiki.status === 'pending' || wiki.description || !wiki.member)}
      <div class="about stack">
        {#if wiki.status === 'pending'}
          <Notice><p>This wiki is waiting for approval. Until then only you can see it.</p></Notice>
        {/if}
        {#if wiki.description}<p class="description">{wiki.description}</p>{/if}
        {#if wiki.member}
          <!-- Nothing to join. -->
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
    {/if}
  {/snippet}
  {#snippet after()}
    {#if wiki?.member}
      <form class="leave" method="get" action="/-/leave"><button class="button quiet">Leave this wiki</button></form>
    {/if}
  {/snippet}
</PageScreen>

<style>
  .about { margin-bottom: 40px; }
  .about > :global(* + *) { margin-top: 16px; }
  .description { font-size: 20px; }
  .leave { margin-top: 32px; }
</style>
