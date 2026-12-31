<script lang="ts">
  import type { License } from '@wikistead/core'
  import { untrack } from 'svelte'
  import Choices from '#lib/look/Choices.svelte'
  import Field from '#lib/look/Field.svelte'
  import LicenseField from '#lib/look/LicenseField.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  let name = $state(untrack(() => form?.values?.name ?? ''))
  let address = $state(untrack(() => form?.values?.address ?? data.address))
  let preset = $state(untrack(() => form?.values?.preset ?? 'members'))
  let license = $state(untrack(() => (form?.values?.license ?? 'cc-by-sa-4.0') as License))
  /** The address follows the name until someone types an address. */
  let follows = $state(untrack(() => address === ''))

  const suggest = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-+|-+$/g, '')

  const presets = [
    { value: 'open', label: 'Open', help: 'Everyone can read. Anyone signed in can edit.' },
    { value: 'members', label: 'Members', help: 'Everyone can read. People ask to join before they edit.' },
    { value: 'private', label: 'Private', help: 'Only people you invite can read or edit.' },
  ]
</script>

<svelte:head><title>Create a wiki – WikiStead</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" {@attach submit({ keep: true })}>
    <h1>Create a wiki</h1>
    <Problem result={form} fields={['name', 'address', 'preset', 'license']} />
    <Field label="Name" name="name" bind:value={name} result={form} required maxlength={80} autocomplete="off"
      oninput={() => { if (follows) address = suggest(name) }} />
    {#if !data.singleWiki}
      <Field label="Address" name="address" bind:value={address} result={form} required minlength={3} maxlength={40} autocomplete="off" autocapitalize="none" spellcheck="false"
        help="Letters a to z, digits and hyphens. This cannot be changed later." oninput={() => { follows = address === '' }}>
        {#snippet after()}<span class="host">.{data.host}</span>{/snippet}
      </Field>
    {/if}
    <Choices legend="Who can take part" name="preset" bind:value={preset} options={presets} result={form} />
    <p class="help">You can change this later, in more detail.</p>
    <LicenseField bind:value={license} result={form} />
    {#if data.needsApproval}<p>The people who run this installation check new wikis before they open to others.</p>{/if}
    <button class="button">Create wiki</button>
  </form>
</div>

<style>
  .host { align-self: center; padding-left: 8px; overflow-wrap: anywhere; min-width: 0; max-width: 55%; }
</style>
