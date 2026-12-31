<script lang="ts">
  import type { RevertItem } from '@wikistead/core'
  import type { Shortened } from '#lib/server/moderation.ts'
  import { REASONS, whatWords } from './words.ts'

  /** Pages and images of a revert. Of a long list, only the beginning is shown. */
  let { list }: { list: Shortened<RevertItem> } = $props()

  function href({ on, id, address, deleted }: RevertItem): string {
    if (on === 'change') return `/-/waiting/${id}`
    if (on === 'file') return deleted ? '/-/files?deleted' : `/-/files/view/${encodeURIComponent(address)}`
    return deleted ? `/-/deleted/${id}` : address === 'home' ? '/' : encodeURI(`/${address}`)
  }
</script>

<ul>
  {#each list.first as item (item.id)}
    <li>
      <a class="title" href={href(item)}>{item.title}</a>
      <span>{whatWords(item)}</span>
      {#if item.link && !item.deleted}<a href="{encodeURI(`/-/compare/${item.address}`)}?from={item.link.from}&to={item.link.to}" aria-label="Compare versions of {item.title}">Compare</a>{/if}
      {#if item.reason}<span class="faint">{REASONS[item.reason]}</span>{/if}
    </li>
  {/each}
</ul>
{#if list.total > list.first.length}<p>And {(list.total - list.first.length).toLocaleString('en-GB')} more.</p>{/if}

<style>
  ul { padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 2px 16px; padding: 8px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  .title { font-weight: 650; }
</style>
