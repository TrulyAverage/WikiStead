<script lang="ts">
  import type { Lettering } from '@wikistead/core'
  import PlotMap from '#lib/look/PlotMap.svelte'

  let { wikis }: { wikis: { name: string; url: string; lettering: Lettering }[] } = $props()
</script>

<svelte:head>
  <title>WikiStead</title>
  <meta name="description" content="A place for wikis that communities can shape themselves, without ads.">
</svelte:head>

<div class="front">
  <div class="say">
    <h1>A wiki your community can shape</h1>
    <p>Change how a page looks by clicking on it, or open the code and write it yourself. No ads. Take everything with you whenever you like.</p>
  </div>
  <PlotMap {wikis} claim="/-/create" />
</div>

<style>
  .front { position: relative; }
  .say { position: absolute; z-index: 1; left: var(--edge); top: 6%; width: 38%; }
  h1 { font-size: clamp(30px, 4.1vw, 66px); line-height: 1.02; }
  p { margin-top: 16px; max-width: 34em; text-wrap: pretty; }
  @media (max-width: 1100px) {
    .say { position: static; width: auto; padding: 32px var(--edge); border-bottom: 2px solid var(--ink); }
    h1 { font-size: clamp(32px, 6vw, 52px); }
  }
</style>
