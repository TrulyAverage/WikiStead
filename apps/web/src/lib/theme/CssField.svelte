<script lang="ts">
  import { type CssProblem, EXAMPLES } from '@wikistead/theme'
  import CssNames from './CssNames.svelte'
  import CodeField from '#lib/edit/CodeField.svelte'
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

  let field: ReturnType<typeof CodeField>
  export const goTo = (place: { line?: number; column?: number }) => field.goTo(place)
  const marks = $derived([...problems, ...hints.map((hint) => ({ ...hint, hint: true }))])

  /** Adds rules below everything else, where they win over what stands above them. */
  function append(rules: string): void {
    const before = field.now().trimEnd()
    const text = `${before}${before && '\n\n'}${rules}\n`
    field.replace(text)
    goTo({ line: text.split('\n').length - rules.split('\n').length })
  }
</script>

<div>
  <label class="label" for="set-css">CSS</label>
  <p class="help" id="css-help">Your rules come on top of the settings under Look and count on pages only. They cannot change anything outside your wiki’s area.</p>
  <CodeField bind:this={field} id="set-css" name="css" label="CSS" text={css} language="css" describedBy="css-help" {marks} {live} {open} {change} />
  <Problems {problems} place="the CSS" anchor="css" goTo={live ? goTo : undefined} />
  <details>
    <summary>Names and examples</summary>
    {#if live}<p class="help">Choose a name to put it where the cursor is.</p>{/if}
    <CssNames insert={live ? (name) => field.insert(name) : undefined} />
    <h2>Examples</h2>
    <ul class="examples">
      {#each EXAMPLES as { title, about, css } (title)}
        <li>{#if live}<button type="button" class="button link" onclick={() => append(css)}>{title}</button>{:else}{title}{/if}<span class="help">{about}</span></li>
      {/each}
    </ul>
    <p><a href="/-/themes/css">Names and examples on a page of their own</a></p>
  </details>
  {#if hints.length > 0}
    <h2>Hints</h2>
    <ul>{#each hints as hint, index (index)}<li><button type="button" class="button link" onclick={() => goTo(hint)}>Line {hint.line}: {hint.message}</button></li>{/each}</ul>
  {/if}
</div>

<style>
  .help { margin: 0 0 8px; }
  h2 { margin: 16px 0 0; font-size: 16px; }
  ul { margin: 6px 0 0; padding: 0; max-height: 14rem; overflow-y: auto; list-style: none; }
  li { padding: 3px; }
  details { margin: 12px 0; }
  summary { width: fit-content; padding: 4px 0; cursor: pointer; text-decoration: underline; text-underline-offset: .16em; }
  .examples { max-height: none; }
  .examples .help { display: block; }
  button { text-align: left; }
</style>
