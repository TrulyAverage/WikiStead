<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import type { ConflictView, Draft } from '#lib/server/editing.ts'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import Differences from './Differences.svelte'

  interface Props {
    conflict: ConflictView
    draft: Draft
    result: FormResult | null
    enhance: ReturnType<typeof submit>
  }
  let { conflict, draft, result, enhance }: Props = $props()

  const by = $derived(conflict.by!.name)
  const themes = $derived(conflict.theme !== null && typeof conflict.theme === 'object' ? conflict.theme : null)
  const titles = $derived(typeof conflict.title === 'string' ? null : conflict.title)
</script>

<form class="stack" method="post" action="?/resolve" enctype="multipart/form-data" {@attach enhance}>
  <h1 tabindex="-1" {@attach (heading) => heading.focus()}>Someone else changed the same part</h1>
  <p>{by} saved this page while you were writing. Choose what to keep in each place. After that you can look at the result and save it.</p>
  <Problem {result} />
  <input type="hidden" name="pageId" value={draft.pageId}>
  <input type="hidden" name="base" value={conflict.revision}>
  <input type="hidden" name="own" value={draft.own}>
  <input type="hidden" name="address" value={draft.address}>
  <input type="hidden" name="summary" value={draft.summary}>
  <input type="hidden" name="tags" value={conflict.tags}>
  <input type="hidden" name="title" value={titles ? titles.mine : conflict.title}>
  {#if titles}<input type="hidden" name="title-theirs" value={titles.theirs}>{/if}
  <input type="hidden" name="theme" value={themes ? themes.mine.id ?? '' : conflict.theme ?? ''}>
  {#if themes}<input type="hidden" name="theme-theirs" value={themes.theirs.id ?? ''}>{/if}
  {#each conflict.parts as part, index (index)}<input type="hidden" name="part-{index}" value={part.source}>{/each}
  <Differences {conflict} mine={{ heading: 'Your version', keep: 'Keep mine', removed: 'Nothing. You removed it.' }}
    theirs={{ heading: `Version by ${by}`, keep: 'Keep theirs', removed: `Nothing. ${by} removed it.` }} />
  <button class="button">Continue</button>
</form>

<style>
  h1:focus { outline: none; }
</style>
