<script lang="ts">
  import type { PageView } from '@wikistead/core'
  import type { Snippet } from 'svelte'
  import { page } from '$app/state'
  import '#lib/look/look.css'
  import Bar from '#lib/look/Bar.svelte'
  import Day from '#lib/look/Day.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import WikiArea from '#lib/look/WikiArea.svelte'
  import { editing, showTheme } from '#lib/look/theme.svelte.ts'
  import { submit } from '#lib/submit.ts'
  import type { LayoutData } from './$types'

  let { data, children }: { data: LayoutData; children: Snippet } = $props()

  const wiki = $derived(page.data.wiki ?? null)
  const onSite = $derived(data.place === 'site')
  /** Screens that belong to the wiki have its look. On the others, only pages that are shown on them do. */
  const area = $derived(page.data.area === true && (wiki !== null || page.data.page !== undefined))
  const reading = $derived(page.data.reading ? page.data.page as Omit<PageView, 'document' | 'look'> : null)
  const look = $derived(page.data.look ?? null)
  $effect(() => { void showTheme(look?.plain ? null : editing.css !== undefined ? editing.css : look?.css ?? null) })
</script>

<a class="skip" href="#content">Skip to content</a>
<Bar {data} {wiki} counts={page.data.counts ?? null} {reading} />

{#if data.person && !data.person.verified}
  <aside aria-label="Confirm your email address"><Notice>
    <p>Confirm your email address to take part. The link is in the mail we sent you.</p>
    {#if onSite}
      <form method="post" action="/-/account?/resend" {@attach submit()}>
        <button class="button quiet">Send the mail again</button>
      </form>
    {:else}
      <a class="button quiet" href="{data.siteUrl}/-/account">Send the mail again</a>
    {/if}
  </Notice></aside>
{/if}

{#if wiki?.block}
  <aside aria-label="You are blocked"><Notice>
    <p>You are blocked on this wiki{#if wiki.block.until}{' '}until <Day date={wiki.block.until} />{/if}. Reason: {wiki.block.reason}</p>
  </Notice></aside>
{/if}

{#if area}<WikiArea {wiki} logo={look?.logo ?? null}>{@render children()}</WikiArea>
{:else}<main id="content" tabindex="-1">{@render children()}</main>{/if}

<footer>
  {#if wiki && !data.singleWiki}<a href={data.siteUrl}>Hosted on WikiStead</a>{/if}
  {#if wiki}<a href="/-/report">Report this wiki</a>{/if}
  {#if look?.css}
    <form method="post" action="/-/plain">
      <input type="hidden" name="next" value={page.url.pathname + page.url.search}>
      <input type="hidden" name="plain" value={look.plain ? '' : '1'}>
      <button class="button link">{look.plain ? 'Show its theme' : 'Show without its theme'}</button>
    </form>
  {/if}
  {#each data.links as { name, url } (name)}<a href={url}>{name}</a>{/each}
  <a href={data.sourceUrl}>Source code</a>
</footer>

<style>
  .skip { position: absolute; left: -999px; z-index: 1; padding: 10px 16px; background: var(--paper); }
  .skip:focus { left: 8px; top: 8px; }
  main:focus { outline: none; }
  footer { display: flex; flex-wrap: wrap; gap: 8px 28px; padding: 24px var(--edge); border-top: 1px solid var(--line); font-size: 15px; }
</style>
