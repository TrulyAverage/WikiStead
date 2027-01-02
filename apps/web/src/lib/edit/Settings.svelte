<script lang="ts">
  import { type Field, type SettingDeclaration, type SettingValue } from '@wikistead/document'
  import { addChild, appendTo, changeSettings, duplicateElementAt, moveElement, placeInTable, removeElementAt, removeInline } from '@wikistead/editor'
  import type { SelectedElement, VisualEditor } from '@wikistead/editor/visual'
  import { colorWarning } from '@wikistead/render'
  import { tick } from 'svelte'
  import Note from './Note.svelte'
  import Setting from './Setting.svelte'
  import Table from './Table.svelte'
  import type { Writing } from './writing.svelte.ts'

  type EditorView = VisualEditor['view']
  type Command = Parameters<VisualEditor['run']>[0]
  type Chosen = { name: string; description: string }
  interface Props {
    writing: Writing
    /** The color behind the text, which colors are checked against. */
    paper: string
    chooseImage(take: (image: Chosen) => void): void
    /** Adds or changes a link in the text of a footnote. */
    link(view: EditorView): void
  }
  let { writing, paper, chooseImage, link }: Props = $props()

  const DESCRIBE = 'Describe this image for people who cannot see it. Leave this empty if it is only decoration.'
  const PARTS_OF_TABLES = ['tableRow', 'tableCell']

  let panel: HTMLElement
  /** On narrow screens the panel is a sheet that opens when someone asks for it. */
  let open = $state(false)

  /** What can be set. The fields of an element that the wiki made itself count as well. */
  const settingsOf = (type: string): [string, SettingDeclaration | Field][] => {
    const { own, settings } = writing.registry.get(type)!
    return own ? own.fields.map((field) => [field.name, field]) : Object.entries(settings)
  }
  const valueOf = (settings: SelectedElement['settings'], name: string, declaration: SettingDeclaration | Field): SettingValue => {
    if (!('name' in declaration)) return settings[name] ?? declaration.default
    // A switch that is only named is on.
    if (declaration.kind === 'toggle') return (settings[name] === '' ? 'true' : settings[name] ?? declaration.start) === 'true'
    return settings[name] ?? declaration.start
  }
  const table = $derived(writing.version >= 0 && writing.visual ? placeInTable(writing.visual.view.state) : null)
  /** The selected element, or else the closest one around the cursor that has something to set. */
  const current: SelectedElement | undefined = $derived(writing.chosen
    ? writing.selected.at(-1)
    : writing.selected.findLast(({ type }) => (table ? type === 'table' : settingsOf(type).length > 0)) ?? writing.selected.at(-1))
  // How a cell is aligned belongs to its column.
  const declared = $derived(current && current.type !== 'tableCell' ? settingsOf(current.type) : [])
  /** An element of this wiki that is gone, or has nothing to fill in. */
  const own = $derived(current?.type.startsWith('own:') ? { gone: writing.registry.get(current.type)!.own === undefined, name: current.type.slice(4) } : null)
  const mayMove = $derived(current !== undefined && !PARTS_OF_TABLES.includes(current.type) && writing.registry.get(current.type)!.placement !== 'inline')

  /** The kind of part that can be added here, such as another tab. */
  const part = $derived.by(() => {
    if (!current) return null
    const { content, placement } = writing.registry.get(current.type)!
    if (typeof content === 'object') return current.type === 'table' ? null : writing.registry.get(content.only[0]!)!
    return placement === 'child' && !PARTS_OF_TABLES.includes(current.type) ? writing.registry.get(current.type)! : null
  })

  const visual = $derived(writing.visual!)
  const missing = (settings: SelectedElement['settings'], { name, label, required, start }: Field) => (required && String(settings[name] ?? start).trim() === '' ? `${label} is not filled in.` : null)
  const can = (command: Parameters<typeof visual.can>[0]) => writing.version >= 0 && visual.can(command)

  /** Everything someone does in one field, until they leave it, is one step to undo. */
  let session = -2
  const change = (name: string, value: SettingValue) => {
    if (current) visual.runQuietly(changeSettings(current.position, { [name]: value }), session)
  }

  /** Chooses an image for the current element, which may be another one by the time the image has arrived. */
  function imageFor(use: (image: Chosen, position: number) => Command): void {
    const place = visual.follow(current!.position)
    chooseImage((image) => {
      const position = place()
      if (writing.mode === 'visual' && position !== null && visual.runQuietly(use(image, position))) return
      writing.note = `The image was added to the wiki as ${image.name}, but the element it was for has changed. Choose it again there.`
    })
  }

  function addPart(): void {
    if (!current || !part) return
    if (part.type !== 'image') return void visual.run(addChild(current.position))
    imageFor(({ name, description }, position) => appendTo(position, { type: 'image', settings: { file: name, ...(description ? { alt: description } : {}) } }))
  }

  async function editCode(): Promise<void> {
    if (!current) return
    visual.selectAt(current.position)
    open = false
    await writing.switchTo('code')
  }

  /** Opens the panel and goes to one of its fields. */
  export async function show(name?: string): Promise<void> {
    open = true
    await tick()
    const field = name && panel.querySelector<HTMLElement>(`[data-setting="${name}"] :is(input, select, [contenteditable])`)
    if (field) field.focus()
    else panel.focus()
    if (current && getComputedStyle(panel).position === 'fixed') visual.reveal(current.position, panel.offsetHeight)
  }
  function close(): void {
    open = false
    visual.focus()
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_no_noninteractive_tabindex (Escape leads back to the text) -->
<section class={['panel', { open }]} aria-label="Settings" tabindex="-1" bind:this={panel} onfocusin={() => { session-- }}
  onkeydown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); close() } }}>
  <header>
    <h2>{current?.label ?? 'Settings'}</h2>
    <button type="button" class="button link close" onclick={close}>Close</button>
  </header>
  {#if writing.selected.length > 1}
    <ol aria-label="Around the cursor">
      {#each writing.selected as element (element.position)}
        <li><button type="button" aria-current={element === current ? 'true' : undefined} onclick={() => visual.selectAt(element.position)}>{element.label}</button></li>
      {/each}
    </ol>
  {/if}
  {#if current && declared.length > 0}
    {#key `${current.type} ${current.position}`}
      <div class="fields">
        {#each declared as [name, declaration] (name)}
          <Setting {name} {declaration} value={valueOf(current.settings, name, declaration)} change={(value) => change(name, value)} assets={visual.assets}
            warning={'name' in declaration ? missing(current.settings, declaration) : declaration.kind === 'color' ? colorWarning(current.type, current.settings, paper) : null}
            help={'help' in declaration ? declaration.help : current.type === 'image' && name === 'alt' && !current.settings.alt ? DESCRIBE : ''}
            choose={() => imageFor((image, position) => changeSettings(position, { [name]: image.name }))} />
        {/each}
      </div>
    {/key}
  {:else if current?.type === 'footnote' && writing.chosen}
    {#key current.position}<Note {writing} {link} />{/key}
  {:else if own?.gone}
    <p class="help">This wiki has no element called "{own.name}" any more. What was filled in stays on the page until you remove it.</p>
  {:else if own && writing.chosen}
    <p class="help">This element has nothing to fill in.</p>
  {:else if !table}
    <p class="help">Select a box, an image or another element to change how it looks.</p>
  {/if}
  {#if table && current?.type !== 'footnote'}<Table {writing} place={table} />{/if}
  {#if current}
    <div class="actions" role="group" aria-label="Change {current.label.toLowerCase()}">
      {#if part}<button type="button" class="button quiet" onclick={addPart}>Add {part.label.toLowerCase()}</button>{/if}
      {#if mayMove}
        <button type="button" class="button quiet" disabled={!can(moveElement('up', current.position))} onclick={() => visual.move('up', current.position)}>Move up</button>
        <button type="button" class="button quiet" disabled={!can(moveElement('down', current.position))} onclick={() => visual.move('down', current.position)}>Move down</button>
        <button type="button" class="button quiet" disabled={!can(duplicateElementAt(current.position))} onclick={() => visual.run(duplicateElementAt(current.position))}>Duplicate</button>
        <button type="button" class="button quiet" onclick={() => visual.run(removeElementAt(current.position))}>Remove</button>
      {:else if current.type === 'footnote'}
        <button type="button" class="button quiet" onclick={() => visual.run(removeInline)}>Remove</button>
      {/if}
      <button type="button" class="button link" onclick={editCode}>Edit its code</button>
    </div>
  {/if}
</section>

<style>
  .panel { padding: 18px 20px 22px; border: 2px solid var(--ink); background: var(--paper); }
  .panel:focus { outline: none; }
  header { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
  h2 { font-size: 21px; }
  .close { display: none; }
  ol { display: flex; flex-wrap: wrap; gap: 2px 0; margin: 8px 0 0; padding: 0; list-style: none; font-size: 15px; }
  li + li::before { content: '/'; margin: 0 7px; color: var(--faint); }
  li button { padding: 2px 0; border: 0; background: none; text-decoration: underline; text-underline-offset: .16em; cursor: pointer; }
  li button[aria-current] { font-weight: 650; text-decoration: none; }
  .fields { display: grid; gap: 18px; margin-top: 18px; }
  .help { margin-top: 14px; }
  .actions { gap: 8px; margin-top: 20px; padding-top: 18px; border-top: 1px solid var(--line); }
  .actions .button { font-size: 15px; }
  .actions .quiet { padding: 6px 11px; }
  .actions .quiet:disabled { border-color: var(--line); color: var(--faint); cursor: default; }
  .actions .link { margin-left: 4px; }

  @media (min-width: 1100px) {
    .panel { position: sticky; top: 64px; max-height: calc(100vh - 80px); overflow-y: auto; }
  }
  @media (max-width: 1099px) {
    .panel { display: none; }
    .panel.open { position: fixed; inset: auto 0 0; z-index: 7; display: block; max-height: 52dvh; overflow-y: auto; border-width: 2px 0 0; }
    .panel.open .fields { grid-template-columns: repeat(auto-fill, minmax(min(100%, 17rem), 1fr)); gap: 18px 32px; }
    .close { display: inline; }
  }
</style>
