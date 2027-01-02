<script lang="ts">
  import { canLink, formatsOf, indent, outdent, setBlock, toggleList, toggleMark } from '@wikistead/editor'
  import { elementEntries } from '@wikistead/editor/visual'
  import Menu from '#lib/look/Menu.svelte'
  import OwnEntries from './OwnEntries.svelte'
  import Shortcuts from './Shortcuts.svelte'
  import type { Writing } from './writing.svelte.ts'

  interface Props {
    writing: Writing
    pick(kind: 'image' | 'gallery'): void
    link(): void
    /** Opens the settings where they have no place beside the text. */
    settings(): void
  }
  let { writing, pick, link, settings }: Props = $props()

  const visual = $derived(writing.visual!)
  type Command = Parameters<typeof visual.run>[0]
  const formats = $derived(writing.version >= 0 ? formatsOf(visual.view.state) : null)
  const can = (command: Command) => writing.version >= 0 && visual.can(command)
  const elements = $derived(elementEntries(writing.registry))
  let shortcuts: ReturnType<typeof Shortcuts>

  const kinds: { name: string; block: string; level?: number; command: Command }[] = [
    { name: 'Paragraph', block: 'paragraph', command: setBlock('paragraph') },
    ...[2, 3, 4].map((level) => ({ name: `Heading ${level}`, block: 'heading', level, command: setBlock('heading', level === 2 ? {} : { level }) })),
    { name: 'Code', block: 'code', command: setBlock('code') },
  ]
</script>

{#snippet button(name: string, command: Command, pressed: boolean | undefined)}
  <button type="button" aria-pressed={pressed} disabled={!can(command)} onclick={() => visual.run(command)}>{name}</button>
{/snippet}

<!-- A click must not take the selection out of the text. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="toolbar" role="group" aria-label="Formatting" onmousedown={(event) => { if (!(event.target as Element).closest('summary')) event.preventDefault() }}>
  {@render button('Bold', toggleMark('bold'), formats?.marks.has('bold'))}
  {@render button('Italic', toggleMark('italic'), formats?.marks.has('italic'))}
  <button type="button" aria-pressed={formats?.marks.has('link')} disabled={writing.version < 0 || !canLink(visual.view.state)} onclick={link}>Link</button>
  <Menu label="Text" name="Kinds of text">
    {#each kinds as { name, block, level, command } (name)}
      <li>{@render button(name, command, formats?.block === block && (level === undefined || formats.level === level))}</li>
    {/each}
  </Menu>
  {@render button('List', toggleList(false), formats?.list === 'plain')}
  {@render button('Numbered list', toggleList(true), formats?.list === 'ordered')}
  <button type="button" onclick={() => pick('image')}>Image</button>
  <Menu label="Add" name="Elements">
    {#each elements.filter(({ own }) => !own) as { name, command, image } (name)}
      <li><button type="button" onclick={() => (command ? visual.run(command) : pick(image!))}>{name}</button></li>
    {/each}
    <OwnEntries entries={elements.filter(({ own }) => own).map(({ name, about, command }) => ({ name, about, use: () => visual.run(command!) }))} />
  </Menu>
  <Menu label="More" name="More formatting">
    <li>{@render button('Strikethrough', toggleMark('strike'), formats?.marks.has('strike'))}</li>
    <li>{@render button('Code in text', toggleMark('code'), formats?.marks.has('code'))}</li>
    <li>{@render button('Indent', indent, undefined)}</li>
    <li>{@render button('Outdent', outdent, undefined)}</li>
    <li><button type="button" onclick={() => shortcuts.open()}>Keyboard shortcuts</button></li>
  </Menu>
  <button type="button" class="settings" onclick={settings}>Settings</button>
</div>
<Shortcuts bind:this={shortcuts} />

<style>
  .toolbar { position: sticky; top: 0; z-index: 6; display: flex; flex-wrap: wrap; gap: 6px 20px; align-items: center; padding: 8px 14px; background: var(--soft); border: 2px solid var(--ink); }
  .toolbar > button { padding: 2px 0; border: 0; background: none; text-decoration: underline; text-underline-offset: .16em; cursor: pointer; }
  .toolbar > button[aria-pressed='true'] { font-weight: 700; text-decoration-thickness: 4px; }
  .toolbar :global(li > button[aria-pressed='true']) { font-weight: 700; }
  .toolbar :global(button:disabled) { color: var(--faint); text-decoration: none; cursor: default; }
  .settings { margin-left: auto; }
  @media (min-width: 1100px) { .settings { display: none; } }
</style>
