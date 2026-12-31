<script lang="ts">
  import { page } from '$app/state'
  import type { LayoutProps } from './$types'

  let { children }: LayoutProps = $props()

  const SCREENS = [['', 'Overview'], ['/reports', 'Reports'], ['/wikis', 'Wikis'], ['/accounts', 'Accounts'], ['/log', 'Log']] as const
</script>

<svelte:head><meta name="robots" content="noindex"></svelte:head>

<nav aria-label="Operator">
  <ul>
    {#each SCREENS as [path, name] (path)}
      <li><a href="/-/operator{path}" aria-current={page.url.pathname === `/-/operator${path}` ? 'page' : undefined}>{name}</a></li>
    {/each}
  </ul>
</nav>
{@render children()}

<style>
  nav { max-width: 1400px; margin: auto; }
  ul { display: flex; flex-wrap: wrap; gap: 4px 24px; margin: 0; padding: 14px var(--edge) 0; list-style: none; }
  a { display: inline-block; padding: 4px 0; }
  a[aria-current] { color: inherit; font-weight: 650; text-decoration: none; }
</style>
