<script lang="ts">
  import type { Editor } from '@wikistead/editor/code'
  import { onDestroy, tick, untrack } from 'svelte'
  import { browser } from '$app/env'
  import type { Found } from './check.ts'

  /** A field for code. It is a plain one until scripts run, and then tells `change` about every input. */
  interface Props {
    id: string
    name: string
    label: string
    text: string
    language?: 'css'
    /** The id of the help for this field. */
    describedBy: string
    rows?: number
    marks?: (Found & { hint?: boolean })[]
    live: boolean
    /** Whether someone can see it. The code editor is only loaded then. */
    open?: boolean
    change(text: string): void
  }
  let { id, name, label, text, language, describedBy, rows = 18, marks = [], live, open = true, change }: Props = $props()

  /** Browsers leave out a line break right after the tag in HTML, which would change the numbers of the lines. */
  const shown = $derived(!browser && text.startsWith('\n') ? `\n${text}` : text)
  let field: HTMLTextAreaElement
  let host: HTMLElement
  let editor: Editor | null = $state.raw(null)
  let failed = $state(false)
  let wanted: { line?: number; column?: number } | null = null
  let closed = false
  onDestroy(() => { closed = true; editor?.destroy() })

  let loading = false
  $effect(() => {
    if (!live || !open || loading) return
    loading = true
    void untrack(start)
  })
  async function start(): Promise<void> {
    try {
      const { createEditor } = await import('@wikistead/editor/code')
      if (closed) return
      const focused = document.activeElement === field
      const at = field.selectionStart
      const made = createEditor(host, { text: field.value, label, describedBy: 'Press Tab to leave this field.', ...(language && { language }), changed: () => change(made.text()) })
      editor = made
      await tick()
      if (focused) {
        const before = field.value.slice(0, at).split('\n')
        made.goTo(before.length, before.at(-1)!.length + 1)
      }
      if (wanted) goTo(wanted)
    } catch {
      // The plain field does all that is needed.
      failed = true
      if (wanted) goTo(wanted)
    }
  }
  $effect(() => editor?.show(marks.flatMap(({ line, column, ...mark }) => (line ? [{ ...mark, line, column: column ?? 1 }] : []))))

  /** Puts the cursor at a place in the text. */
  export function goTo(place: { line?: number; column?: number }): void {
    const { line, column = 1 } = place
    if (live && !editor && !failed) return void (wanted = place)
    wanted = null
    if (!line) return (editor ?? field).focus()
    if (editor) return editor.goTo(line, column)
    const lines = field.value.split('\n')
    const at = lines.slice(0, line - 1).reduce((sum, text) => sum + text.length + 1, 0) + column - 1
    field.focus()
    field.setSelectionRange(at, at)
    field.scrollTop = field.scrollHeight * (line - 5) / lines.length
  }

  /** Whether someone has put the cursor somewhere. */
  let placed = false

  /** Puts a text where the cursor is, or at the end if nobody has chosen a place yet. */
  export function insert(name: string): void {
    if (!placed && now().trim() !== '') {
      const text = `${now().trimEnd()}\n\n${name}`
      replace(`${text}\n`)
      return goTo({ line: text.split('\n').length, column: text.length - text.lastIndexOf('\n') })
    }
    if (editor) return editor.insert(name)
    field.setRangeText(name, field.selectionStart, field.selectionEnd, 'end')
    field.focus()
    change(field.value)
  }

  export const now = (): string => editor?.text() ?? field.value
  export function replace(next: string): void {
    if (editor) return editor.update(next)
    field.value = next
    change(next)
  }
</script>

<div bind:this={host} hidden={!editor} onfocusin={() => { placed = true }}></div>
<textarea {id} class="input" {name} {rows} spellcheck="false" autocapitalize="none" autocomplete="off" wrap="off" aria-describedby={describedBy} hidden={editor !== null}
  bind:this={field} value={shown} onfocus={() => { placed = true }} oninput={() => change(field.value)}></textarea>

<style>
  .input { width: 100%; font: 15px/1.6 ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace; resize: vertical; tab-size: 2; }
  .input:not([hidden]) { display: block; }
  @media (max-width: 560px) { .input { font-size: 16px; } }
</style>
