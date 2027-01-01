<script lang="ts">
  import '@wikistead/render/base.css'
  import '@wikistead/theme/area.css'

  /** A small wiki with real elements in a theme. It is only a picture, so nothing in it can be used. */
  let { name, lettering, description, html, of }: {
    name: string
    lettering: string
    description: string
    html: string
    /** What the style sheet of the sample calls it. */
    of: string
  } = $props()
</script>

<div class="sample" aria-hidden="true" inert>
  <div class="ws-area sample-{of}">
    <div class="ws-layout">
      <div class="ws-header"><span class="ws-name lettering {lettering}">{name}</span><p class="ws-description">{description || 'What this wiki is about'}</p></div>
      <div class="ws-menu"><ul class="ws-links"><li>Pages</li><li>Recent changes</li><li>Members</li></ul></div>
      <div class="ws-sheet"><h1>A page</h1><div class="ws-page">{@html html}</div></div>
    </div>
  </div>
</div>

<style>
  .sample { width: 288px; max-width: 100%; height: 192px; overflow: hidden; border: 1px solid var(--line); background: var(--paper); contain: strict; }
  .ws-area { width: 960px; height: 640px; overflow: hidden; transform: scale(.3); transform-origin: 0 0; }
  h1 { margin-bottom: 16px; }
</style>
