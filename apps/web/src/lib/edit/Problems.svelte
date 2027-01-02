<script lang="ts">
  import type { Found } from './check.ts'

  /** Mistakes in the text, or in what `place` says, or hints, which keep nobody from saving. `goTo` is missing until the editor runs. */
  let { problems, goTo, place = 'the text', anchor, hints = false }: { problems: Found[]; goTo?: (problem: Found) => void; place?: string; anchor?: string; hints?: boolean } = $props()
  /** The first mistake of each line can be linked to. */
  const idOf = (problem: Found, index: number) => (anchor && problems.findIndex(({ line }) => line === problem.line) === index ? `${anchor}-${problem.line}` : undefined)
  const line = (problem: Found) => (problem.line ? `Line ${problem.line}: ` : '')
</script>

<div role="status">
  {#if problems.length > 0}
    {#if hints}<p class="hints">{problems.length === 1 ? 'One thing to check. You can save anyway.' : `${problems.length} things to check. You can save anyway.`}</p>
    {:else}<p class="wrong">{problems.length === 1 ? `One mistake in ${place}` : `${problems.length} mistakes in ${place}`}</p>{/if}
  {/if}
</div>
{#if problems.length > 0}
  <ul>
    {#each problems as problem, index (index)}
      <li id={idOf(problem, index)}>
        {#if goTo}<button type="button" class="button link" onclick={() => goTo(problem)}>{line(problem)}{problem.message}</button>
        {:else}<p>{line(problem)}{problem.message}</p>{/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  .hints { margin-top: 10px; }
  ul { margin: 6px 0 0; padding: 0; max-height: 14rem; overflow-y: auto; list-style: none; }
  li { padding: 3px; }
  button { text-align: left; }
</style>
