<script lang="ts">
  import type { ThemePart, ThemeValues } from '@wikistead/theme'
  import type { Snippet } from 'svelte'
  import Control from './Control.svelte'
  import { PART_NAMES, settingsOf } from './values.ts'

  /** All settings of a theme. Without scripts, every part is open. With them, one is, and tabs lead to the others. */
  interface Props {
    values: ThemeValues
    published: ThemeValues
    typed: Record<string, string>
    wrong: Record<string, string>
    live: boolean
    part: ThemePart
    change(name: string, value: unknown, typed: string): void
    images?: Snippet<[string]>
  }
  let { values, published, typed, wrong, live, part = $bindable(), change, images }: Props = $props()

  const PARTS = Object.entries(PART_NAMES) as [ThemePart, string][]

  function move(event: KeyboardEvent): void {
    const at = PARTS.findIndex(([name]) => name === part)
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: PARTS.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    part = PARTS.at(next % PARTS.length)![0]
    document.getElementById(`tab-${part}`)?.focus()
  }
</script>

{#if live}
  <div class="tabs" role="tablist" aria-label="Parts of the theme" tabindex="-1" onkeydown={move}>
    {#each PARTS as [name, label] (name)}
      {const mistakes = $derived(settingsOf(name).some((setting) => setting in wrong))}
      <button type="button" role="tab" id="tab-{name}" aria-selected={part === name} aria-controls="part-{name}" tabindex={part === name ? 0 : -1} onclick={() => { part = name }}>{label}{#if mistakes}<span class="mistake"> (mistake)</span>{/if}</button>
    {/each}
  </div>
{/if}
{#each PARTS as [name, label] (name)}
  <section id="part-{name}" class="part" role={live ? 'tabpanel' : undefined} aria-labelledby={live ? `tab-${name}` : `title-${name}`} hidden={live && part !== name}>
    <h2 id="title-{name}" class={{ hidden: live }}>{label}</h2>
    {#each settingsOf(name) as setting (setting)}
      <Control name={setting} {values} {published} typed={typed[setting]} wrong={wrong[setting]} {live} {change} {images} />
    {/each}
  </section>
{/each}

<style>
  .tabs { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-bottom: 24px; border-bottom: 1px solid var(--line); }
  .tabs button { padding: 4px 0; border: 0; border-bottom: 4px solid transparent; background: none; cursor: pointer; }
  .tabs button:hover { border-color: var(--line); }
  .tabs [aria-selected='true'] { border-color: var(--ink); font-weight: 650; }
  .mistake { color: var(--red); }
  .part { display: grid; gap: 22px; }
  .part[hidden] { display: none; }
  .part + .part { margin-top: 48px; }
</style>
