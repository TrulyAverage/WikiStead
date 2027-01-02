<script lang="ts">
  import Menu from '#lib/look/Menu.svelte'
  import type { Editor } from '@wikistead/editor/code'
  import type { Sample } from '@wikistead/editor/samples'
  import OwnEntries from './OwnEntries.svelte'

  let { editor, elements, image }: { editor: Editor; elements: Sample[]; image(): void } = $props()

  const buttons: { label: string; use(): void }[] = [
    { label: 'Bold', use: () => editor.wrap('**', '**', 'bold text') },
    { label: 'Italic', use: () => editor.wrap('*', '*', 'italic text') },
    { label: 'Link', use: () => editor.wrap('[', '](/page)', 'text of the link') },
    { label: 'Heading', use: () => editor.prefix('## ') },
    { label: 'List', use: () => editor.prefix('- ') },
    { label: 'Image', use: () => image() },
  ]
</script>

<div class="toolbar" role="group" aria-label="Insert">
  {#each buttons as { label, use } (label)}<button type="button" onclick={use}>{label}</button>{/each}
  <Menu label="Add" name="Elements">
    {#each elements.filter(({ own }) => !own) as { type, label, inline, markup } (type)}
      <li><button type="button" onclick={() => (inline ? editor.insert(markup) : editor.insertBlock(markup))}>{label}</button></li>
    {/each}
    <OwnEntries entries={elements.filter(({ own }) => own).map(({ label, about, markup }) => ({ name: label, about, use: () => editor.insertBlock(markup) }))} />
  </Menu>
</div>

<style>
  .toolbar { display: flex; flex-wrap: wrap; gap: 6px 20px; align-items: center; padding: 8px 14px; background: var(--soft); border: 2px solid var(--ink); border-bottom: 0; }
  .toolbar > button { padding: 2px 0; border: 0; background: none; text-decoration: underline; text-underline-offset: .16em; cursor: pointer; }
</style>
