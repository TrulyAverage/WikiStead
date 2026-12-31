<script lang="ts">
  let { settings }: { settings(): void } = $props()
</script>

<div class="toolbar" role="toolbar" aria-label="Formatting">
  <button type="button" class="settings" onclick={settings}>Settings</button>
</div>

<style>
  .toolbar { position: sticky; top: 0; z-index: 4; display: flex; flex-wrap: wrap; gap: 6px 20px; align-items: center; padding: 8px 14px; background: #eef3f3; border: 2px solid var(--ink); border-bottom: 0; }
  button { padding: 2px 0; border: 0; background: none; text-decoration: underline; text-underline-offset: .16em; cursor: pointer; }
  .settings { margin-left: auto; }
  @media (min-width: 1100px) { .settings { display: none; } }
</style>
