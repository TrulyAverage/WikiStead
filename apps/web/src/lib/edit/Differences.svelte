<script lang="ts">
  import PageBody from '#lib/page/PageBody.svelte'
  import { nameOfTheme } from '#lib/theme-name.ts'
  import type { ConflictView } from '#lib/server/editing.ts'

  interface Side {
    heading: string
    /** What choosing this side is called. */
    keep: string
    /** Shown in place of a text that this side took out. */
    removed: string
  }
  /** Lets someone choose a side wherever two versions disagree. The fields are `title-choice`, `theme-choice` and `choice-` with the number of the part. */
  let { conflict, mine, theirs }: { conflict: ConflictView; mine: Side; theirs: Side } = $props()

  const numbered = $derived.by(() => {
    let number = 0
    return conflict.parts.map((part) => ({ ...part, number: part.kind === 'conflict' ? ++number : 0 }))
  })
  const themes = $derived(conflict.theme !== null && typeof conflict.theme === 'object' ? conflict.theme : null)
  const titles = $derived(typeof conflict.title === 'string' ? null : conflict.title)
</script>

{#snippet choices(name: string, both: boolean)}
  <div class="choices">
    {#each [['mine', mine.keep], ['theirs', theirs.keep], ...(both ? [['both', 'Keep both']] : [])] as [value, label] (value)}
      <label><input type="radio" {name} {value} required> {label}</label>
    {/each}
  </div>
{/snippet}

{#if titles}
  <fieldset>
    <legend>Title</legend>
    <div class="versions">
      <div><h2>{mine.heading}</h2><p>{titles.mine}</p></div>
      <div><h2>{theirs.heading}</h2><p>{titles.theirs}</p></div>
    </div>
    {@render choices('title-choice', false)}
  </fieldset>
{/if}
{#if themes}
  <fieldset>
    <legend>Theme</legend>
    <div class="versions">
      <div><h2>{mine.heading}</h2><p>{nameOfTheme(themes.mine)}</p></div>
      <div><h2>{theirs.heading}</h2><p>{nameOfTheme(themes.theirs)}</p></div>
    </div>
    {@render choices('theme-choice', false)}
  </fieldset>
{/if}
{#each numbered as part, index (index)}
  {#if part.kind === 'conflict'}
    <fieldset>
      <legend>Difference {part.number}</legend>
      <div class="versions">
        <div><h2>{mine.heading}</h2>{#if part.mine}<PageBody html={part.mine} css={part.number === 1 ? conflict.css : ''} sheets={conflict.sheets} />{:else}<p>{mine.removed}</p>{/if}</div>
        <div><h2>{theirs.heading}</h2>{#if part.theirs}<PageBody html={part.theirs} css="" sheets={conflict.sheets} />{:else}<p>{theirs.removed}</p>{/if}</div>
      </div>
      {@render choices(`choice-${index}`, true)}
    </fieldset>
  {/if}
{/each}

<style>
  h2 { margin-bottom: 10px; font-size: 17px; }
  fieldset { padding-top: 16px; border-top: 2px solid var(--ink); }
  legend { float: left; width: 100%; margin-bottom: 14px; font-size: 22px; font-weight: 750; font-stretch: 88%; }
  .versions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 40px; clear: both; }
  .choices { display: flex; flex-wrap: wrap; gap: 8px 28px; margin-top: 18px; padding: 10px 14px; background: var(--soft); }
  .choices label { display: flex; gap: 9px; align-items: center; cursor: pointer; font-weight: 650; }
  input[type='radio'] { width: 20px; height: 20px; margin: 0; accent-color: var(--red); }
  @media (max-width: 700px) { .versions { grid-template-columns: minmax(0, 1fr); } }
</style>
