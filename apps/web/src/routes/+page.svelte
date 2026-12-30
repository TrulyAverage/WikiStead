<script lang="ts">
  import FrontPage from '#lib/FrontPage.svelte'
  import Setup from '#lib/Setup.svelte'
  import WikiHome from '#lib/WikiHome.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

{#if data.screen === 'front'}
  <FrontPage wikis={data.wikis} />
{:else if data.screen === 'wiki'}
  <WikiHome wiki={data.wiki} signIn={data.signIn} signedIn={data.person !== null} />
{:else}
  <Setup person={data.person} />
{/if}
