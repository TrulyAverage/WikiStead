<script lang="ts">
  import FrontPage from '#lib/FrontPage.svelte'
  import Setup from '#lib/Setup.svelte'
  import HomeScreen from '#lib/page/HomeScreen.svelte'
  import type { PageProps } from './$types'

  let { data }: PageProps = $props()
</script>

{#if data.screen === 'front'}
  <FrontPage wikis={data.wikis} />
{:else if data.screen === 'wiki'}
  <HomeScreen page={data.page} body={data.body} excerpt={data.excerpt} license={data.license} merged={data.merged} wiki={data.wiki} signIn={data.signIn} signedIn={data.person !== null} />
{:else}
  <Setup person={data.person} />
{/if}
