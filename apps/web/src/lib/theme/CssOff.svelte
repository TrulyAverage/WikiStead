<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Notice from '#lib/look/Notice.svelte'

  let { off }: { off: { at: Date; reason: string } | null } = $props()
</script>

{#if off}
  <Notice><p>An operator of this site switched off the CSS of all themes and elements here on <Day date={off.at} />. Reason: {off.reason}. Pages show everything without that CSS until an operator switches it on again. You can still change and publish it.</p></Notice>
{/if}
