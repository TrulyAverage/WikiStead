<script lang="ts">
  import { formatsOf, toggleMark } from '@wikistead/editor'
  import { createNoteEditor, type NoteEditor, type VisualEditor } from '@wikistead/editor/visual'
  import { untrack } from 'svelte'
  import type { Writing } from './writing.svelte.ts'

  /** The text of the selected footnote. */
  let { writing, link }: { writing: Writing; link(view: VisualEditor['view']): void } = $props()

  let note: NoteEditor | null = $state.raw(null) as NoteEditor | null
  let version = $state(0)
  const formats = $derived(note && version >= 0 ? formatsOf(note.view.state) : null)

  function host(element: HTMLElement) {
    const { view, assets } = untrack(() => writing.visual!)
    const created = createNoteEditor(element, view, assets, { label: 'Text of the footnote', changed: () => { version++ }, link: () => link(created.view), notice: (text) => { writing.note = text } })
    note = created
    return () => {
      created.destroy()
      note = null
    }
  }
  $effect(() => {
    void writing.version
    untrack(() => note?.update())
  })

  const mark = (type: 'bold' | 'italic') => {
    toggleMark(type)(note!.view.state, note!.view.dispatch)
    note!.view.focus()
  }
</script>

<div data-setting="note" class="around">
  <p class="label">Text</p>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions (a click must not take the selection out of the text) -->
  <div class="tools" role="group" aria-label="Formatting of the footnote" onmousedown={(event) => event.preventDefault()}>
    <button type="button" aria-pressed={formats?.marks.has('bold')} onclick={() => mark('bold')}>Bold</button>
    <button type="button" aria-pressed={formats?.marks.has('italic')} onclick={() => mark('italic')}>Italic</button>
    <button type="button" aria-pressed={formats?.marks.has('link')} onclick={() => link(note!.view)}>Link</button>
  </div>
  <div {@attach host}></div>
</div>

<style>
  .around { margin-top: 18px; }
  .tools { display: flex; gap: 6px 18px; margin-bottom: 8px; }
  button { padding: 2px 0; border: 0; background: none; text-decoration: underline; text-underline-offset: .16em; cursor: pointer; }
  button[aria-pressed='true'] { font-weight: 700; text-decoration-thickness: 4px; }
</style>
