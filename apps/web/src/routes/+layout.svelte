<script lang="ts">
  import type { Snippet } from 'svelte'
  import { page } from '$app/state'
  import '#lib/look/look.css'
  import Day from '#lib/look/Day.svelte'
  import Menu from '#lib/look/Menu.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import { submit } from '#lib/submit.ts'
  import type { LayoutData } from './$types'

  let { data, children }: { data: LayoutData; children: Snippet } = $props()

  const wiki = $derived(page.data.wiki ?? null)
  const counts = $derived(page.data.counts ?? null)
  const numbered = (label: string, number: number) => (number > 0 ? `${label} (${number})` : label)
  /** A page is open to this person although the wiki around it is not. */
  const hidden = $derived(!wiki && page.data.page !== undefined)
  const onSite = $derived(data.place === 'site')
  const here = $derived(encodeURIComponent(page.url.pathname + page.url.search))
  const signIn = $derived(onSite ? `/-/sign-in${page.url.pathname === '/' && !data.singleWiki ? '' : `?next=${here}`}` : `/-/enter?to=${here}`)
  const current = (path: string) => (page.url.pathname === path ? 'page' as const : undefined)
</script>

<a class="skip" href="#content">Skip to content</a>
<header>
  {#if wiki}
    <a class="lettering {wiki.lettering} name" href="/">{wiki.name}</a>
    <nav aria-label="Wiki">
      <a href="/-/pages" aria-current={current('/-/pages')}>Pages</a>
      <a href="/-/changes" aria-current={current('/-/changes')}>Recent changes</a>
      <a href="/-/members" aria-current={current('/-/members')}>Members</a>
      {#if counts}
        <Menu label={numbered('Moderate', counts.waiting + counts.reports)}>
          <li><a href="/-/waiting" aria-current={current('/-/waiting')}>{numbered('Waiting', counts.waiting)}</a></li>
          <li><a href="/-/reports" aria-current={current('/-/reports')}>{numbered('Reports', counts.reports)}</a></li>
          <li><a href="/-/blocks" aria-current={current('/-/blocks')}>Blocked people</a></li>
          <li><a href="/-/log" aria-current={current('/-/log')}>Log</a></li>
        </Menu>
      {:else if wiki.standing?.waits}
        <a href="/-/waiting" aria-current={current('/-/waiting')}>Your changes</a>
      {/if}
      {#if wiki.can.manage}<a href="/-/settings" aria-current={current('/-/settings')}>Settings</a>{/if}
      <a class="small" href="/-/search" aria-current={current('/-/search')}>Search</a>
    </nav>
    {#if page.url.pathname !== '/-/search'}
      <form class="search" role="search" action="/-/search" aria-label="Search this wiki">
        <input class="input" type="search" name="q" aria-label="Search this wiki" maxlength="200" size="14" autocomplete="off" required>
        <button class="button quiet">Search</button>
      </form>
    {/if}
  {:else if hidden}
    <a class="name" href="/">{page.url.hostname}</a>
  {:else}
    <a class="logo" href={data.siteUrl}>WikiStead</a>
  {/if}
  {#if data.place !== 'nowhere'}
    <nav class="account" aria-label="Account">
      {#if data.person}
        {#if data.person.operator && onSite}<a href="/-/operator" aria-current={current('/-/operator')}>Operator</a>{/if}
        <a href="{data.siteUrl}/-/account" aria-current={onSite ? current('/-/account') : undefined}>{data.person.username}</a>
        <form method="post" action="/-/sign-out">
          <button class="button link">{data.singleWiki ? 'Sign out' : 'Sign out of all wikis'}</button>
        </form>
      {:else}
        <a href={signIn}>Sign in</a>
      {/if}
      {#if onSite && !data.singleWiki}<a class="button" href="/-/create">Create a wiki</a>{/if}
    </nav>
  {/if}
</header>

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

<main id="content" tabindex="-1">{@render children()}</main>

<footer>
  {#if wiki && !data.singleWiki}<a href={data.siteUrl}>Hosted on WikiStead</a>{/if}
  {#if wiki}<a href="/-/report">Report this wiki</a>{/if}
  {#each data.links as { name, url } (name)}<a href={url}>{name}</a>{/each}
  <a href={data.sourceUrl}>Source code</a>
</footer>

<style>
  .skip { position: absolute; left: -999px; z-index: 1; padding: 10px 16px; background: var(--paper); }
  .skip:focus { left: 8px; top: 8px; }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 28px;
    padding: 12px var(--edge);
    border-bottom: 2px solid var(--ink);
  }
  .logo { font-weight: 800; font-stretch: 112%; font-size: 22px; text-decoration: none; }
  .name { font-size: 26px; text-decoration: none; }
  nav { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 20px; }
  nav a[aria-current] { font-weight: 700; text-decoration-thickness: 3px; }
  .account { margin-left: auto; }
  .small { display: none; }
  .search { display: flex; }
  .search .input { width: auto; padding: 5px 10px; }
  .search .button { padding: 5px 12px; border-left: 0; }
  @media (max-width: 560px) {
    .account { margin-left: 0; }
    .small { display: inline; }
    .search { display: none; }
  }
  main:focus { outline: none; }
  footer { display: flex; flex-wrap: wrap; gap: 8px 28px; padding: 24px var(--edge); border-top: 1px solid var(--line); font-size: 15px; }
</style>
