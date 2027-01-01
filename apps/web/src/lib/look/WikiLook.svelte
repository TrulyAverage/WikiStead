<script lang="ts">
  import '@wikistead/theme/area.css'
  import type { MenuEntry } from '@wikistead/core'
  import type { Logo } from '@wikistead/theme'
  import type { Snippet } from 'svelte'
  import WikiMenu from './WikiMenu.svelte'

  /** What a theme changes: the name of a wiki, its menu and the sheet below them. */
  interface Props {
    wiki: { name: string; lettering: string; description: string; menu: MenuEntry[] } | null
    logo: Logo | null
    /** Whether it is only a picture of a wiki. */
    still?: boolean
    sheet: Snippet
  }
  let { wiki, logo, still = false, sheet }: Props = $props()

  const src = $derived(logo && `/-/theme/image/${encodeURIComponent(logo.image)}`)
</script>

<div class="ws-layout">
  {#if wiki}
    <section class="ws-header" aria-label={still ? undefined : 'About this wiki'}>
      <svelte:element this={still ? 'span' : 'a'} class="ws-name lettering {wiki.lettering}" href={still ? undefined : '/'}>
        {#if logo}<img class="ws-logo" {src} alt={logo.place === 'instead' ? wiki.name : ''}>{/if}{#if logo?.place !== 'instead'}<span>{wiki.name}</span>{/if}
      </svelte:element>
      {#if wiki.description}<p class="ws-description">{wiki.description}</p>{/if}
    </section>
    <WikiMenu entries={wiki.menu} />
  {/if}
  {@render sheet()}
</div>
