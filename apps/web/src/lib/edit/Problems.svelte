<script lang="ts">
  import type { Found } from './check.ts'

  /** Mistakes in the text. `goTo` is missing until the editor runs. */
  let { problems, goTo }: { problems: Found[]; goTo?: (problem: Found) => void } = $props()
  const line = (problem: Found) => (problem.line ? `Line ${problem.line}: ` : '')
</script>

<div role="status">
  {#if problems.length > 0}<p class="wrong">{problems.length === 1 ? 'One mistake in the text' : `${problems.length} mistakes in the text`}</p>{/if}
</div>
{#if problems.length > 0}
  <ul>
    {#each problems as problem, index (index)}
      <li>
        {#if goTo}<button type="button" class="button link" onclick={() => goTo(problem)}>{line(problem)}{problem.message}</button>
        {:else}<p>{line(problem)}{problem.message}</p>{/if}
      </li>
    {/each}
  </ul>
{/if}

<style>
  ul { margin: 6px 0 0; padding: 0; max-height: 14rem; overflow-y: auto; list-style: none; }
  li { padding: 3px; }
  button { text-align: left; }
</style>
