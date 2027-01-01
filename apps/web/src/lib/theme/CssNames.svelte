<script lang="ts">
  import { CLASSES, CUSTOM_PROPERTIES } from '@wikistead/theme'

  /** The names that CSS can rely on. With `insert` they are buttons. */
  let { insert }: { insert?(name: string): void } = $props()

  const groups = [
    ...CLASSES.map(({ title, classes }) => ({ title, names: classes.map(({ names, about }) => ({ names: names.map((name) => `.${name}`), about })) })),
    { title: 'Custom properties', names: CUSTOM_PROPERTIES },
  ]
</script>

<div class="names">
{#each groups as group (group.title)}
  <h2>{group.title}</h2>
  <dl>
    {#each group.names as { names, about } (names[0])}
      <div>
        <dt>{#each names as name (name)}{#if insert}<button type="button" class="button link" onclick={() => insert(name)}><code>{name}</code></button>{:else}<code>{name}</code>{/if}{' '}{/each}</dt>
        <dd>{about}</dd>
      </div>
    {/each}
  </dl>
{/each}
</div>

<style>
  .names { container-type: inline-size; }
  h2 { margin: 20px 0 0; font-size: 18px; }
  dl { margin: 4px 0 0; }
  dl > div { padding: 6px 0; border-top: 1px solid var(--line); }
  @container (min-width: 700px) { dl > div { display: grid; grid-template-columns: 20rem minmax(0, 1fr); gap: 24px; } }
  dt { overflow-wrap: anywhere; }
  dt code { margin-right: 6px; }
  dd { margin: 0; color: var(--faint); }
</style>
