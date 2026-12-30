<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import type { ConflictView, Draft } from '#lib/server/editing.ts'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'

  interface Props {
    conflict: ConflictView
    draft: Draft
    result: FormResult | null
    enhance: ReturnType<typeof submit>
  }
  let { conflict, draft, result, enhance }: Props = $props()

  const numbered = $derived.by(() => {
    let number = 0
    return conflict.parts.map((part) => ({ ...part, number: part.kind === 'conflict' ? ++number : 0 }))
  })
  const titles = $derived(typeof conflict.title === 'string' ? null : conflict.title)
</script>

{#snippet choices(name: string, both: boolean)}
  <div class="choices">
    {#each [['mine', 'Keep mine'], ['theirs', 'Keep theirs'], ...(both ? [['both', 'Keep both']] : [])] as [value, label] (value)}
      <label><input type="radio" {name} {value} required> {label}</label>
    {/each}
  </div>
{/snippet}

<form class="stack" method="post" action="?/resolve" enctype="multipart/form-data" {@attach enhance}>
  <h1 tabindex="-1" {@attach (heading) => heading.focus()}>Someone else changed the same part</h1>
  <p>{conflict.by.name} saved this page while you were writing. Choose what to keep in each place. After that you can look at the result and save it.</p>
  <Problem {result} />
  <input type="hidden" name="pageId" value={draft.pageId}>
  <input type="hidden" name="base" value={conflict.revision}>
  <input type="hidden" name="address" value={draft.address}>
  <input type="hidden" name="summary" value={draft.summary}>
  <input type="hidden" name="tags" value={conflict.tags}>
  <input type="hidden" name="title" value={titles ? titles.mine : conflict.title}>
  {#if titles}
    <fieldset>
      <legend>Title</legend>
      <input type="hidden" name="title-theirs" value={titles.theirs}>
      <div class="versions">
        <div><h2>Your version</h2><p>{titles.mine}</p></div>
        <div><h2>Version by {conflict.by.name}</h2><p>{titles.theirs}</p></div>
      </div>
      {@render choices('title-choice', false)}
    </fieldset>
  {/if}
  {#each numbered as part, index (index)}
    <input type="hidden" name="part-{index}" value={part.source}>
    {#if part.kind === 'conflict'}
      <fieldset>
        <legend>Difference {part.number}</legend>
        <div class="versions">
          <div><h2>Your version</h2>{#if part.mine}<PageBody html={part.mine} css={part.number === 1 ? conflict.css : ''} />{:else}<p>Nothing. You removed it.</p>{/if}</div>
          <div><h2>Version by {conflict.by.name}</h2>{#if part.theirs}<PageBody html={part.theirs} css="" />{:else}<p>Nothing. {conflict.by.name} removed it.</p>{/if}</div>
        </div>
        {@render choices(`choice-${index}`, true)}
      </fieldset>
    {/if}
  {/each}
  <button class="button">Continue</button>
</form>

<style>
  h1:focus { outline: none; }
  h2 { margin-bottom: 10px; font-size: 17px; }
  fieldset { padding-top: 16px; border-top: 2px solid var(--ink); }
  legend { float: left; width: 100%; margin-bottom: 14px; font-size: 22px; font-weight: 750; font-stretch: 88%; }
  legend + :global(*) { clear: both; }
  .versions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px 40px; clear: both; }
  .choices { display: flex; flex-wrap: wrap; gap: 8px 28px; margin-top: 18px; padding: 10px 14px; background: #eef3f3; }
  .choices label { display: flex; gap: 9px; align-items: center; cursor: pointer; font-weight: 650; }
  input[type='radio'] { width: 20px; height: 20px; margin: 0; accent-color: var(--red); }
  @media (max-width: 700px) { .versions { grid-template-columns: minmax(0, 1fr); } }
</style>
