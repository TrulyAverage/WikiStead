<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const wiki = $derived(data.own)
  const title = $derived(wiki.deleted ? `${wiki.name} is deleted` : `Delete ${wiki.name}`)
</script>

<svelte:head><title>{title} – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>{title}</h1>
  {#if data.kept}<Notice status><p>The wiki is back, as it was before.</p></Notice>{/if}
  <Problem result={form} fields={['address', 'current']} />
  {#if wiki.deleted}
    {#if wiki.deleted.reason}
      <p>The people who run this website deleted it. Reason: {wiki.deleted.reason}</p>
      <p>It is removed for good on <Day date={wiki.deleted.until} />.</p>
    {:else}
      <p>Nobody can read or change it any more. On <Day date={wiki.deleted.until} /> it is removed for good, with every page, image and version.</p>
      <form method="post" action="?/keep" {@attach submit()}><button class="button">Bring the wiki back</button></form>
    {/if}
  {:else if wiki.status === 'suspended'}
    <p>This wiki is suspended. Only the people who run this website can delete it.</p>
  {:else}
    <p>The wiki closes at once, for you and for everyone else. For 14 days you can bring it back here.</p>
    <p>After that, every page, image and version is removed for good, and anyone can take the address {wiki.address}.</p>
    <form class="narrow stack" method="post" action="?/delete" {@attach submit({ keep: true })}>
      <Field label="Address of the wiki" name="address" value={form?.values?.address} result={form} required autocomplete="off" autocapitalize="none" spellcheck="false"
        help="Type {wiki.address} to show that you mean this wiki." />
      <Field label="Your password" name="current" type="password" result={form} autocomplete="current-password" required />
      <div class="actions">
        <button class="button">Delete wiki</button>
        <a class="button quiet" href="/-/account">Cancel</a>
      </div>
    </form>
  {/if}
  {#if wiki.deleted || data.kept}<p><a href="/-/account">Your account</a></p>{/if}
</div>
