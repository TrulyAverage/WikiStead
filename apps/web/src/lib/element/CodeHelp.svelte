<script lang="ts">
  import { FIELD_EXAMPLE, SNIPPETS } from './snippets.ts'

  /** What can stand in the code of an element. With scripts, each part can be put where the cursor is. */
  let { insert }: { insert?: (code: string) => void } = $props()
</script>

<details>
  <summary>What you can write here</summary>
  <p>The code is the same as on a page. A name in brackets, such as <code>{FIELD_EXAMPLE}</code>, becomes what people fill in for that field. It can stand in text, in links and in settings.</p>
  <ul>
    {#each SNIPPETS as { title, about, code } (title)}
      <li>
        {#if insert}<button type="button" class="button link" onclick={() => insert(code)}>{title}</button>{:else}<strong>{title}</strong>{/if}
        <span class="help">{about}</span>
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (it scrolls) -->
        <pre tabindex="0" role="region" aria-label="Code for {title.toLowerCase()}">{code}</pre>
      </li>
    {/each}
  </ul>
</details>

<style>
  summary { width: fit-content; padding: 4px 0; cursor: pointer; text-decoration: underline; text-underline-offset: .16em; }
  details { margin: 12px 0; }
  ul { margin: 10px 0 0; padding: 0; list-style: none; }
  li { padding: 8px 3px; }
  .help { display: block; }
  pre { margin: 6px 0 0; padding: 8px 10px; overflow-x: auto; background: var(--soft); font-size: 14px; }
</style>
