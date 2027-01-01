<script lang="ts">
  import { allValues, type ThemeValues } from '@wikistead/theme'

  /** A small picture of a theme. Drawn, because the security policy does not allow colors in style attributes. */
  let { values }: { values: ThemeValues } = $props()

  const all = $derived(allValues(values) as Record<string, string | number | boolean>)
  const color = (name: string, otherwise: string) => String(all[name] || all[otherwise])
  const beside = $derived(all.menuPlace === 'left')
  const wide = $derived(all.pageWidth === 0 || Number(all.pageWidth) >= 1000)
  const left = $derived(beside ? 30 : wide ? 6 : all.pagePlace === 'center' ? 20 : 6)
  const width = $derived(beside ? 84 : wide ? 108 : 80)
  const round = $derived(Math.min(Number(all.corners) / 4, 6))
</script>

<svg viewBox="0 0 120 76" aria-hidden="true">
  <rect width="120" height="76" fill={color('backdrop', 'paper')} />
  <rect width="120" height="17" fill={color('headerPaper', 'backdrop')} />
  <rect x={all.namePlace === 'center' ? 38 : 6} y="5.5" width="44" height="6" fill={color('headerInk', 'ink')} />
  {#if beside}{#each [24, 31, 38] as y (y)}<rect x="6" {y} width="16" height="2.5" fill={color('menuInk', 'ink')} />{/each}
  {:else if all.menuPlace === 'top'}<rect y="17" width="120" height="7" fill={color('menuPaper', 'headerPaper')} />{#each [6, 24, 42] as x (x)}<rect {x} y="19.5" width="13" height="2.5" fill={color('menuInk', 'ink')} />{/each}{/if}
  <rect x={left} y="28" {width} height="60" rx={round} fill={String(all.paper)} stroke={color('pageBorderInk', 'line')} stroke-width={Math.min(Number(all.pageBorder), 2)} />
  <rect x={left + 7} y="35" width={width * 0.5} height="5" fill={color('headingInk', 'ink')} />
  <rect x={left + 7} y="46" width={width - 14} height="2.5" fill={String(all.ink)} />
  <rect x={left + 7} y="52" width={width * 0.35} height="2.5" fill={String(all.ink)} />
  <rect x={left + 9 + width * 0.35} y="52" width={width * 0.2} height="2.5" fill={String(all.link)} />
  <rect x={left + 7} y="61" width={width - 14} height="9" fill={String(all.blue)} fill-opacity=".3" stroke={String(all.blue)} stroke-width=".8" />
</svg>

<style>
  svg { display: block; width: 100%; height: auto; border: 1px solid var(--line); }
</style>
