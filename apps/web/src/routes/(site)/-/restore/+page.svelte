<script lang="ts">
  import { untrack } from 'svelte'
  import Day from '#lib/look/Day.svelte'
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { sizeOf } from '#lib/size.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  let name = $state(untrack(() => form?.values?.name ?? data.name))
  let address = $state(untrack(() => form?.values?.address ?? data.address))
  const problem = $derived(form?.problem?.field === 'archive' ? form.problem.message : null)
  const running = $derived(data.restores.find(({ status }) => status === 'waiting' || status === 'running'))
  const over = $derived(data.restores.filter(({ status }) => status === 'ready' || status === 'failed'))
</script>

<svelte:head><title>Restore a wiki – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>Restore a wiki</h1>
  <p>This makes a new wiki from an archive that was exported on a website running WikiStead. It gets every page and image with their history, and the settings.</p>
  <p>You become its only owner. Names stay next to what people wrote, but nobody from the archive gets an account or a role here.</p>
  {#if running}
    <p>You are already restoring <a href="/-/restore/{running.id}">{running.name}</a>. You can restore another wiki after that.</p>
  {:else}
    <!-- A plain form, because browsers show by themselves how much of a large file is sent. -->
    <form class="narrow stack" method="post" enctype="multipart/form-data">
      <Problem result={form} fields={['name', 'address', 'archive']} />
      <Field label="Name" name="name" bind:value={name} result={form} maxlength={80} autocomplete="off" help="Leave this empty to keep the name in the archive." />
      {#if !data.singleWiki}
        <Field label="Address" name="address" bind:value={address} result={form} required minlength={3} maxlength={40} autocomplete="off" autocapitalize="none" spellcheck="false"
          help="Letters a to z, digits and hyphens. This cannot be changed later.">
          {#snippet after()}<span class="host">.{data.host}</span>{/snippet}
        </Field>
      {/if}
      <div>
        <label class="label" for="archive">Archive</label>
        <input id="archive" name="archive" type="file" accept=".zip,application/zip" required aria-describedby="archive-help{problem ? ' archive-wrong' : ''}" aria-invalid={problem ? 'true' : undefined}>
        {#if problem}<p class="wrong" id="archive-wrong">{problem}</p>{/if}
        <p class="help" id="archive-help">A file ending in .zip, up to {sizeOf(data.most)}. Keep this page open until it is sent.</p>
      </div>
      <button class="button">Restore wiki</button>
    </form>
  {/if}

  {#if over.length > 0}
    <h2>Earlier restores</h2>
    <ul>
      {#each over as restore (restore.id)}
        <li><Day date={restore.at} />: <a href="/-/restore/{restore.id}">{restore.name}</a>{restore.status === 'failed' ? ' could not be restored' : ''}</li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .host { align-self: center; padding-left: 8px; overflow-wrap: anywhere; min-width: 0; max-width: 55%; }
  input[type='file'] { display: block; max-width: 100%; margin-bottom: 8px; }
  ul { padding: 0; list-style: none; }
  li { padding: 10px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
</style>
