<script lang="ts">
  import type { CssProblem } from '@wikistead/theme'
  import { browser } from '$app/env'
  import Problems from '#lib/edit/Problems.svelte'

  /** The CSS of a theme with its mistakes. It works in a plain form, and tells `change` about every input once scripts run. */
  interface Props {
    css: string
    problems: CssProblem[]
    live: boolean
    change(css: string): void
  }
  let { css, problems, live, change }: Props = $props()

  /** Browsers leave out a line break right after the tag in HTML, which would change the numbers of the lines. */
  const shown = $derived(!browser && css.startsWith('\n') ? `\n${css}` : css)
  let field: HTMLTextAreaElement
  /** Puts the cursor at a place in the CSS. */
  export function goTo({ line, column = 1 }: { line?: number; column?: number }): void {
    if (!line) return field.focus()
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
  <textarea id="set-css" class="input" name="css" rows="18" spellcheck="false" autocapitalize="none" autocomplete="off" wrap="off" aria-describedby="css-help"
    bind:this={field} value={shown} oninput={() => change(field.value)}></textarea>
  <Problems {problems} place="the CSS" anchor="css" goTo={live ? goTo : undefined} />
</div>

<style>
  .help { margin: 0 0 8px; }
  .input { display: block; width: 100%; font: 15px/1.6 ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace; resize: vertical; tab-size: 2; }
  @media (max-width: 560px) { .input { font-size: 16px; } }
</style>
