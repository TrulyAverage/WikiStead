<script lang="ts">
  import type { PageView, WikiView } from '@wikistead/core'
  import { formatPageName } from '@wikistead/core/page-names'
  import { page } from '$app/state'
  import { pagePath, toolPath } from '#lib/page-path.ts'
  import type { LayoutData } from '../../routes/$types'
  import type { Shown } from '#lib/server/pages.ts'
  import Menu from './Menu.svelte'
  import PlainSwitch from './PlainSwitch.svelte'

  /**
   * The bar above every screen. It looks the same on all wikis and no theme reaches it, so the tools in it are always
   * where people expect them.
   */
  let { data, wiki, counts, reading, look }: {
    /** What the whole website knows. Screens have data under the same names. */
    data: LayoutData
    wiki: WikiView | null
    counts: { waiting: number; reports: number } | null
    /** The page on the screen, if the screen is for reading it. */
    reading: Omit<PageView, 'document' | 'look'> | null
    look: Shown | null
  } = $props()

  const numbered = (label: string, number: number) => (number > 0 ? `${label} (${number})` : label)
  const onSite = $derived(data.place === 'site')
  const here = $derived(encodeURIComponent(page.url.pathname + page.url.search))
  const signIn = $derived(onSite ? `/-/sign-in${page.url.pathname === '/' && !data.singleWiki ? '' : `?next=${here}`}` : `/-/enter?to=${here}`)
  const current = (path: string) => (page.url.pathname === path ? 'page' as const : undefined)
  const home = $derived(reading && pagePath(reading) === '/')
  const more = $derived(reading ? [
    ...(reading.can.rename && !home ? [{ label: 'Rename', tool: 'rename' }] : []),
    ...(reading.can.delete && !home ? [{ label: 'Delete', tool: 'delete' }] : []),
    ...(reading.can.manage ? [{ label: 'Permissions', tool: 'access' }] : []),
  ] : [])
</script>

<header>
  {#if wiki}<a class="name" href="/">{wiki.name}</a>
  <!-- A page can be open to people who may not see the wiki around it. -->
  {:else if page.data.page !== undefined}<a class="name" href="/">{page.url.hostname}</a>
  {:else}<a class="logo" href={data.siteUrl}>WikiStead</a>{/if}
  {#if wiki}
    {#if page.url.pathname !== '/-/search'}
      <form role="search" action="/-/search" aria-label="Search this wiki">
        <input class="input" type="search" name="q" aria-label="Search this wiki" maxlength="200" size="14" autocomplete="off" required>
        <button class="button quiet">Search</button>
      </form>
    {/if}
    <a class="small" href="/-/search" aria-current={current('/-/search')}>Search</a>
  {/if}
  {#if reading}
    <nav aria-label="Page">
      {#if reading.can.edit}<a href={toolPath('edit', reading)}>Edit</a>{/if}
      <a href={toolPath('history', reading)}>History</a>
      {#if more.length > 0}
        <Menu label="More">
          {#each more as { label, tool } (tool)}<li><a href={toolPath(tool, reading)}>{label}</a></li>{/each}
        </Menu>
      {/if}
      <a href="/-/report?page={encodeURIComponent(formatPageName(reading))}">Report<span class="hidden">{' '}this page</span></a>
    </nav>
  {/if}
  <!-- CSS can make a page so long that nobody gets to the one in the footer. -->
  {#if look && (look.own || page.data.body?.sheets.length)}<PlainSwitch plain={look.plain} />{/if}
  {#if wiki && (counts || wiki.standing?.waits || wiki.can.manage)}
    <nav aria-label="This wiki">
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
    </nav>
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

<style>
  header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 26px; padding: 9px var(--edge); border-bottom: 2px solid var(--ink); font-size: 16px; }
  .logo { font-weight: 800; font-stretch: 112%; font-size: 22px; text-decoration: none; }
  .name { min-width: 0; font-weight: 700; text-decoration: none; overflow-wrap: anywhere; }
  .name:hover { text-decoration: underline; }
  nav { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 18px; }
  a[aria-current] { font-weight: 700; text-decoration-thickness: 3px; }
  .account { margin-left: auto; }
  .small { display: none; }
  [role='search'] { display: flex; }
  [role='search'] .input { width: auto; padding: 4px 10px; }
  [role='search'] .button { padding: 4px 12px; border-left: 0; }
  @media (max-width: 760px) {
    .small { display: inline; }
    [role='search'] { display: none; }
  }
  @media (max-width: 560px) {
    header { gap: 8px 20px; }
    .name { flex: 1 1 60%; }
    .account { margin-left: 0; }
  }
</style>
