<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Notice from '#lib/look/Notice.svelte'

  let { off }: { off: { at: Date; reason: string } | null } = $props()
</script>

{#if off}
  <Notice><p>An operator of this site switched off the CSS of all themes here on <Day date={off.at} />. Reason: {off.reason}. Pages show the settings of a theme without its CSS until an operator switches it on again. You can still change and publish it.</p></Notice>
{/if}
