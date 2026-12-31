<script lang="ts">
  import Notice from '#lib/look/Notice.svelte'
  import WaitingList from '#lib/page/WaitingList.svelte'
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const declinedNow = $derived(result?.done?.declined as number | undefined)
  const moderates = $derived(data.wiki?.can.moderate ?? false)
  const title = $derived(!moderates ? 'Your waiting changes' : data.declined ? 'Declined changes' : 'Waiting for approval')
  const next = $derived(new URLSearchParams({ ...(data.person && { person: data.person }), ...(data.declined && { declined: '' }), before: data.next ?? '' }))
</script>

<svelte:head>
  <title>{title} – {data.wiki?.name}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen stack">
  <h1>{title}</h1>
  {#if data.done}<Notice status><p>{data.done === 'approved' ? 'Approved.' : 'Declined.'}</p></Notice>{/if}
  {#if declinedNow !== undefined}<Notice status><p>{declinedNow === 1 ? '1 change is' : `${declinedNow} changes are`} declined.</p></Notice>{/if}
  {#if moderates}
    <p>{#if data.declined}<a href="/-/waiting">Changes that wait</a>{:else}<a href="/-/waiting?declined">Changes declined in the last 30 days</a>{/if}</p>
    {#if data.person}<p>Only changes by {data.person}. <a href={data.declined ? '/-/waiting?declined' : '/-/waiting'}>Show all</a></p>{/if}
  {:else if data.wiki?.standing?.waits}
    <p>Others see your changes after a moderator has checked them. Once {data.wiki.standing.needed === 1 ? 'one is' : `${data.wiki.standing.needed} are`} approved, you no longer have to wait.</p>
  {/if}
  {#if data.changes.length === 0}<p>{data.declined ? 'Nothing was declined.' : 'Nothing is waiting.'}</p>{:else}<WaitingList changes={data.changes} />{/if}
  {#if data.next}<a class="button quiet" href="?{next}">More changes</a>{/if}
  {#if data.about}
    <form class="narrow stack" method="post" action="?/declineAll&person={encodeURIComponent(data.person)}" {@attach submit()}>
      <h2>Decline everything by {data.person}</h2>
      <Problem {result} fields={['reason']} />
      <input type="hidden" name="accountId" value={data.about}>
      <Field label="Reason (optional)" name="reason" value={result?.values?.reason ?? ''} {result} maxlength={300} autocomplete="off" help="{data.person} and other moderators see it." />
      <button class="button quiet">Decline all by {data.person}</button>
    </form>
  {/if}
  {#if data.turnedDown.length > 0}
    <h2>Declined</h2>
    <p>You can edit these and send them again. They disappear after 30 days.</p>
    <WaitingList changes={data.turnedDown} />
  {/if}
</div>
