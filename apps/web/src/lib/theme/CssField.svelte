<script lang="ts">
  import type { Editor } from '@wikistead/editor/code'
  import type { CssProblem } from '@wikistead/theme'
  import { onDestroy, tick, untrack } from 'svelte'
  import { browser } from '$app/env'
  import Problems from '#lib/edit/Problems.svelte'

  /** The CSS of a theme with its mistakes. It works in a plain form, and tells `change` about every input once scripts run. */
  interface Props {
    css: string
    problems: CssProblem[]
    hints?: CssProblem[]
    live: boolean
    /** Whether someone can see it. The code editor is only loaded then. */
    open: boolean
    change(css: string): void
  }
  let { css, problems, hints = [], live, open, change }: Props = $props()

  /** Browsers leave out a line break right after the tag in HTML, which would change the numbers of the lines. */
  const shown = $derived(!browser && css.startsWith('\n') ? `\n${css}` : css)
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
      const made = createEditor(host, { text: field.value, label: 'CSS', describedBy: 'Press Tab to leave the CSS.', language: 'css', changed: () => change(made.text()) })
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
  $effect(() => editor?.show([...problems, ...hints.map((hint) => ({ ...hint, hint: true }))]))

  /** Puts the cursor at a place in the CSS. */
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
</script>

<div>
  <label class="label" for="set-css">CSS</label>
  <p class="help" id="css-help">Your rules come on top of the settings under Look and count on pages only. They cannot change anything outside your wiki’s area.</p>
  <div bind:this={host} hidden={!editor}></div>
  <textarea id="set-css" class="input" name="css" rows="18" spellcheck="false" autocapitalize="none" autocomplete="off" wrap="off" aria-describedby="css-help" hidden={editor !== null}
    bind:this={field} value={shown} oninput={() => change(field.value)}></textarea>
  <Problems {problems} place="the CSS" anchor="css" goTo={live ? goTo : undefined} />
  {#if hints.length > 0}
    <h2>Hints</h2>
    <ul>{#each hints as hint, index (index)}<li><button type="button" class="button link" onclick={() => goTo(hint)}>Line {hint.line}: {hint.message}</button></li>{/each}</ul>
  {/if}
</div>

<style>
  .help { margin: 0 0 8px; }
  .input { width: 100%; font: 15px/1.6 ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace; resize: vertical; tab-size: 2; }
  .input:not([hidden]) { display: block; }
  h2 { margin: 16px 0 0; font-size: 16px; }
  ul { margin: 6px 0 0; padding: 0; max-height: 14rem; overflow-y: auto; list-style: none; }
  li { padding: 3px; }
  button { text-align: left; }
  @media (max-width: 560px) { .input { font-size: 16px; } }
</style>
