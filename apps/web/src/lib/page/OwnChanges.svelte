<script lang="ts">
  import type { PageView } from '@wikistead/core'
  import Notice from '#lib/look/Notice.svelte'
  import { nameOf, pagePath } from '#lib/page-path.ts'
  import { submit } from '#lib/submit.ts'

  /** What waits for a moderator on this page. It stands outside the part that themes change, because CSS could hide it there. */
  let { page }: { page: Omit<PageView, 'document' | 'look'> } = $props()

  const own = $derived(page.waiting.find(({ kind }) => kind === 'edit'))
  const move = $derived(page.waiting.find(({ kind }) => kind === 'rename'))
</script>

{#if own || move}
  <aside aria-label="Your changes to this page">
    {#if own && page.shown === 'waiting'}
      <Notice>
        <p>Waiting for a moderator. Only you and moderators see this version.</p>
        <div class="actions">
          <a href="?published">See the published version</a>
          <form method="post" action="/-/waiting/{own.id}?/withdraw" {@attach submit()}><button class="button quiet">Withdraw your version</button></form>
        </div>
      </Notice>
    {:else if own}
      <Notice><p>This is what everyone else sees.</p><a href={pagePath(page)}>See your waiting version</a></Notice>
    {/if}
    {#if move?.to}
      <Notice>
        <p>The new address {nameOf(move.to)} waits for a moderator.</p>
        <form method="post" action="/-/waiting/{move.id}?/withdraw" {@attach submit()}><button class="button quiet">Withdraw the new address</button></form>
      </Notice>
    {/if}
  </aside>
{/if}
