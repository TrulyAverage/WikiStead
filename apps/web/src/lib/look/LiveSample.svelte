<script lang="ts">
  import '@wikistead/render/base.css'
  import type { Logo } from '@wikistead/theme'
  import WikiLook from './WikiLook.svelte'

  /** A small wiki with real elements in a theme. It is only a picture, so nothing in it can be used. */
  let { name, lettering, description, html, of, logo = null }: {
    name: string
    lettering: string
    description: string
    html: string
    /** What the style sheet of the sample calls it. */
    of: string
    logo?: Logo | null
  } = $props()

  const wiki = $derived({
    name, lettering, description: description || 'What this wiki is about',
    menu: [{ label: 'Pages', to: '/-/pages' }, { label: 'Recent changes', to: '/-/changes' }, { label: 'Members', to: '/-/members' }],
  })
</script>

<div class="sample" aria-hidden="true" inert>
  <div class="ws-area sample-{of}">
    <WikiLook {wiki} {logo} still>
      {#snippet sheet()}<div class="ws-sheet"><h1>A page</h1><div class="ws-page">{@html html}</div></div>{/snippet}
    </WikiLook>
  </div>
</div>

<style>
  .sample { width: 288px; max-width: 100%; height: 192px; overflow: hidden; border: 1px solid var(--line); background: var(--paper); contain: strict; }
  .ws-area { width: 960px; height: 640px; overflow: hidden; transform: scale(.3); transform-origin: 0 0; }
  h1 { margin-bottom: 16px; }
</style>
