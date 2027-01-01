<script lang="ts">
  import type { ThemePart, ThemeValues } from '@wikistead/theme'
  import type { Snippet } from 'svelte'
  import Control from './Control.svelte'
  import Tabs from './Tabs.svelte'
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
    /** Settings that the CSS changes as well, with the line. */
    lines: Map<string, number>
    openLine?(line: number): void
  }
  let { values, published, typed, wrong, live, part = $bindable(), change, images, lines, openLine }: Props = $props()

  const PARTS = Object.entries(PART_NAMES) as [ThemePart, string][]
</script>

{#if live}
  <Tabs label="Parts of the theme" bind:selected={() => part, (name) => { part = name as ThemePart }} tabs={PARTS.map(([name, label]) => ({ name, label, mistake: settingsOf(name).some((setting) => setting in wrong) }))} />
{/if}
{#each PARTS as [name, label] (name)}
  <section id="part-{name}" class="part" role={live ? 'tabpanel' : undefined} aria-labelledby={live ? `tab-${name}` : `title-${name}`} hidden={live && part !== name}>
    <h2 id="title-{name}" class={{ hidden: live }}>{label}</h2>
    {#each settingsOf(name) as setting (setting)}
      <Control name={setting} {values} {published} typed={typed[setting]} wrong={wrong[setting]} {live} {change} {images} line={lines.get(setting)} {openLine} />
    {/each}
  </section>
{/each}

<style>
  .part { display: grid; gap: 22px; }
  .part[hidden] { display: none; }
  .part + .part { margin-top: 48px; }
</style>
