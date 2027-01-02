<script lang="ts">
  /** The elements that the wiki made itself, at the end of a menu. */
  interface Entry { name: string; about?: string; use(): void }
  let { entries }: { entries: Entry[] } = $props()
  const id = $props.id()
</script>

{#if entries.length > 0}
  <li class="group">
    <p id="{id}-group">This wiki</p>
    <ul aria-labelledby="{id}-group">
      {#each entries as { name, about, use }, index (index)}
        <li><button type="button" onclick={use}>{name}{#if about}{' '}<span>{about}</span>{/if}</button></li>
      {/each}
    </ul>
  </li>
{/if}

<style>
  .group { max-width: 19rem; margin-top: 6px; padding-top: 8px; border-top: 1px solid var(--line); }
  p { padding: 0 16px 2px; font-size: 15px; font-weight: 650; }
  ul { margin: 0; padding: 0; list-style: none; }
  span { display: block; font-size: 15px; color: var(--faint); }
</style>
