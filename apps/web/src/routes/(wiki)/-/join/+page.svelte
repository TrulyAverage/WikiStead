<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const problem = $derived(form?.problem?.field === 'message' ? form.problem.message : null)
</script>

<svelte:head><title>Ask to join</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit()}>
    <h1>{data.wiki?.joinPolicy === 'automatic' ? 'Join' : 'Ask to join'} {data.wiki?.name ?? 'this wiki'}</h1>
    <Problem result={form} fields={['message']} />
    {#if data.wiki?.joinPolicy !== 'automatic'}
      <div>
        <label class="label" for="message">Message to the moderators (optional)</label>
        <textarea class="input" id="message" name="message" rows="4" maxlength="500" aria-describedby={problem ? 'message-wrong' : undefined}
          aria-invalid={problem ? 'true' : undefined} value={form?.values?.message ?? ''}></textarea>
        {#if problem}<p class="wrong" id="message-wrong">{problem}</p>{/if}
      </div>
    {/if}
    <button class="button">{data.wiki?.joinPolicy === 'automatic' ? 'Join this wiki' : 'Send request'}</button>
  </form>
</div>
