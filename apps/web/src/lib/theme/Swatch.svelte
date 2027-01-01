<script lang="ts">
  /** A sample of a color. Drawn, because the security policy does not allow colors in style attributes. */
  let { color }: { color: string } = $props()
</script>

<svg viewBox="0 0 16 16" aria-hidden="true"><rect width="16" height="16" fill={color} /></svg>

<style>
  svg { width: 1em; height: 1em; border: 1px solid var(--ink); vertical-align: -0.12em; }
</style>
