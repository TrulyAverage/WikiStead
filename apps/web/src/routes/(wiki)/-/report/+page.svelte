<script lang="ts">
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const problem = $derived(result?.problem?.field === 'text' ? result.problem.message : null)
</script>

<svelte:head>
  <title>Report {data.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen">
  {#if result?.done?.sent}
    <div class="stack">
      <h1>Report {data.name}</h1>
      <Notice status><p>Your report is sent. Thank you.</p></Notice>
      <a class="button quiet" href="/">Go to the front page</a>
    </div>
  {:else}
    <form class="narrow stack" method="post" {@attach submit()}>
      <h1>Report {data.name}</h1>
      <p>
        {#if data.toOperators}The people who run this website read this{data.person ? ' and see your name' : ''}. For a problem on one page, use the link below that page.
        {:else}The moderators of this wiki read this{data.person ? ' and see your name' : ''}.{/if}
      </p>
      <Problem {result} fields={['text']} />
      <div>
        <label class="label" for="text">What is wrong?</label>
        <textarea class="input" id="text" name="text" rows="6" maxlength="1000" required value={result?.values?.text ?? ''}
          aria-describedby={problem ? 'text-wrong' : undefined} aria-invalid={problem ? 'true' : undefined}></textarea>
        {#if problem}<p class="wrong" id="text-wrong">{problem}</p>{/if}
      </div>
      <button class="button">Send report</button>
    </form>
  {/if}
</div>
