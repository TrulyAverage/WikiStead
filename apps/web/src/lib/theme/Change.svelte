<script lang="ts">
  import Swatch from './Swatch.svelte'

  /** One setting that changed, in words, with samples of colors. */
  let { label, was, now }: { label: string; was: string; now: string } = $props()
</script>

{#snippet value(text: string)}{text}{#if text.startsWith('#')}{' '}<Swatch color={text} />{/if}{/snippet}
{label}: {@render value(was)}, now {@render value(now)}
