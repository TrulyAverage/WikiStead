<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const frontPage = $derived(form?.action === 'frontPage' ? form : null)
  const problem = $derived(frontPage?.problem?.field === 'addresses' ? frontPage.problem.message : null)
</script>

<svelte:head><title>Operator – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>Operator</h1>

  <h2>Wikis waiting for approval</h2>
  <Problem result={form} fields={['addresses']} />
  {#each data.pending as wiki (wiki.id)}
    <Notice>
      <p><b>{wiki.name}</b> at {wiki.address}.{data.host}, by {wiki.createdBy ?? 'a deleted account'}, <Day date={wiki.createdAt} /></p>
      <form class="actions" method="post" {@attach submit()}>
        <input type="hidden" name="wiki" value={wiki.id}>
        <button class="button" formaction="?/approve">Approve</button>
        <button class="button quiet" formaction="?/decline">Decline and delete</button>
      </form>
    </Notice>
  {:else}
    <p>None.</p>
  {/each}

  <h2>Front page</h2>
  <form class="narrow stack" method="post" action="?/frontPage" {@attach submit({ keep: true })}>
    {#if frontPage?.done}<Notice status><p>The front page is updated.</p></Notice>{/if}
    <div>
      <label class="label" for="addresses">Wikis on the map</label>
      <textarea class="input" id="addresses" name="addresses" rows={data.size} spellcheck="false" autocapitalize="none"
        aria-describedby="addresses-help{problem ? ' addresses-wrong' : ''}" aria-invalid={problem ? 'true' : undefined}
        value={frontPage?.values?.addresses ?? data.frontPage}></textarea>
      {#if problem}<p class="wrong" id="addresses-wrong">{problem}</p>{/if}
      <p class="help" id="addresses-help">One address per line, up to {data.size}. Wikis that visitors cannot read are left out.</p>
    </div>
    <button class="button">Save</button>
  </form>
</div>
