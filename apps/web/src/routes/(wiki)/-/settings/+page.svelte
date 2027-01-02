<script lang="ts">
  import { untrack } from 'svelte'
  import type { Action, JoinPolicy, License, Permissions, WikiSettings } from '@wikistead/core'
  import Choices from '#lib/look/Choices.svelte'
  import Field from '#lib/look/Field.svelte'
  import LicenseField from '#lib/look/LicenseField.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { LICENSE_NAMES } from '#lib/licenses.ts'
  import { ACTION_NAMES, AUDIENCES } from '#lib/roles.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  /** What someone else saved in the meantime, when saving was refused because of it. */
  const saved = $derived(form?.problem?.code === 'settings-changed' ? form.problem.details as unknown as WikiSettings : null)

  function typed(): Omit<WikiSettings, 'version'> {
    const values = form?.values
    if (!values) return structuredClone($state.snapshot(data.settings)) as WikiSettings
    return {
      name: values.name ?? '', description: values.description ?? '', lettering: values.lettering as WikiSettings['lettering'],
      license: values.license as License, joinPolicy: values.joinPolicy as JoinPolicy,
      approvals: Number(values.approvals),
      permissions: Object.fromEntries(data.actions.map(({ action }) => [action, values[action]])) as Permissions,
    }
  }
  let settings = $state(untrack(typed))
  let ready = $state(false)
  $effect(() => { ready = true })

  const JOINING: { value: JoinPolicy; label: string; help: string }[] = [
    { value: 'automatic', label: 'Right away', help: 'Anyone signed in becomes a member by pressing a button.' },
    { value: 'request', label: 'By asking', help: 'A moderator accepts or declines each request.' },
    { value: 'invitation', label: 'By invitation', help: 'Only people with an invitation can join.' },
  ]
  const joiningName = (policy: JoinPolicy) => JOINING.find(({ value }) => value === policy)?.label
  const LETTERING_NAMES = {
    sturdy: 'Sturdy', narrow: 'Narrow', wide: 'Wide', light: 'Light', airy: 'Airy', bookish: 'Bookish', slanted: 'Slanted', typewriter: 'Typewriter',
  }
  const PRESET_NAMES = { open: 'Open', members: 'Members', private: 'Private' }

  function fill(preset: keyof typeof PRESET_NAMES) {
    settings.joinPolicy = data.presets[preset].joinPolicy
    settings.permissions = { ...data.presets[preset].permissions }
  }
  const problemOf = (action: Action) => (form?.problem?.field === action ? form.problem.message : null)
</script>

<svelte:head><title>Settings – {data.wiki?.name}</title></svelte:head>

{#snippet other(differs: boolean, value: string | undefined)}
  {#if differs}<p class="saved">Now saved: {value || 'nothing'}</p>{/if}
{/snippet}

<div class="screen">
  <form class="stack" method="post" {@attach submit({ keep: true })}>
    <h1>Settings</h1>
    <input type="hidden" name="version" value={saved?.version ?? data.settings.version}>
    {#if form?.done}<Notice status><p>Settings saved.</p></Notice>{/if}
    <Problem result={form} fields={['name', 'description', 'lettering', 'license', 'joinPolicy', 'approvals', ...data.actions.map(({ action }) => action)]} />
    {#if saved}<p>What they saved is shown below wherever it differs from your choice. Saving again uses your choices.</p>{/if}

    <div class="narrow stack">
      <Field label="Name" name="name" bind:value={settings.name} result={form} required maxlength={80} autocomplete="off" />
      {@render other(!!saved && saved.name !== settings.name, saved?.name)}
      <Field label="Description" name="description" bind:value={settings.description} result={form} maxlength={300} autocomplete="off" help="One or two sentences for people who find this wiki." />
      {@render other(!!saved && saved.description !== settings.description, saved?.description)}
    </div>

    <fieldset>
      <legend class="label">Lettering of the name</legend>
      <div class="letterings">
        {#each data.letterings as lettering (lettering)}
          <label>
            <input type="radio" name="lettering" value={lettering} bind:group={settings.lettering}>
            <span><span class="sample lettering {lettering}">{settings.name || 'Name'}</span><span class="help">{LETTERING_NAMES[lettering]}</span></span>
          </label>
        {/each}
      </div>
    </fieldset>
    {@render other(!!saved && saved.lettering !== settings.lettering, saved && LETTERING_NAMES[saved.lettering] || undefined)}

    <div class="narrow">
      <LicenseField bind:value={settings.license} result={form} help="A change applies to text written from then on. Earlier authors agreed to the old license." />
      {@render other(!!saved && saved.license !== settings.license, saved ? LICENSE_NAMES[saved.license].name : undefined)}
    </div>

    <h2>Who can take part</h2>
    <p><a href="/-/members">Members and invitations</a></p>
    {#if ready}
      <div class="actions">
        <span>Fill in from:</span>
        {#each Object.entries(PRESET_NAMES) as [preset, label] (preset)}
          <button type="button" class="button quiet" onclick={() => fill(preset as keyof typeof PRESET_NAMES)}>{label}</button>
        {/each}
      </div>
    {/if}
    <div class="narrow">
      <Choices legend="How people join" name="joinPolicy" bind:value={settings.joinPolicy} options={JOINING} result={form} />
      {@render other(!!saved && saved.joinPolicy !== settings.joinPolicy, saved ? joiningName(saved.joinPolicy) : undefined)}
    </div>

    <div class="narrow">
      <Field label="Changes a newcomer needs approved" name="approvals" type="number" min={0} max={50} required result={form} value={String(settings.approvals)}
        oninput={(event) => { settings.approvals = event.currentTarget.valueAsNumber }} help="A moderator checks what new members change until this many of their changes are approved. 0 turns this off." />
      {@render other(!!saved && saved.approvals !== settings.approvals, saved ? String(saved.approvals) : undefined)}
    </div>

    <h3>Who may do what</h3>
    <p>A category or a page can have rules of its own. <a href="/-/access">Permissions of categories</a></p>
    <div class="permissions">
      {#each data.actions as { action, roles } (action)}
        <div class="permission">
          <label for="may-{action}">{ACTION_NAMES[action].label}</label>
          <div>
            <select class="select" id="may-{action}" name={action} bind:value={settings.permissions[action]}
              aria-describedby={ACTION_NAMES[action].help ? `about-${action}` : undefined} aria-invalid={problemOf(action) ? 'true' : undefined}>
              {#each roles as role (role)}<option value={role} selected={role === settings.permissions[action]}>{AUDIENCES[role]}</option>{/each}
            </select>
            {#if ACTION_NAMES[action].help}<p class="help" id="about-{action}">{ACTION_NAMES[action].help}</p>{/if}
            {#if problemOf(action)}<p class="wrong">{problemOf(action)}</p>{/if}
            {@render other(!!saved && saved.permissions[action] !== settings.permissions[action], saved ? AUDIENCES[saved.permissions[action]] : undefined)}
          </div>
        </div>
      {/each}
    </div>

    <button class="button">Save settings</button>
  </form>

  <h2>Look</h2>
  <ul>
    <li><a href="/-/themes">Themes</a></li>
    <li><a href="/-/elements">Elements</a></li>
    <li><a href="/-/menu">Menu</a></li>
  </ul>

  {#if data.wiki?.role === 'owner'}
    <h2>The whole wiki</h2>
    <p>Only owners can do this. You may have to sign in again on the main website.</p>
    <ul>
      <li><a href="{data.siteUrl}/-/export/{data.wiki.address}">Export this wiki</a></li>
      <li><a href="{data.siteUrl}/-/delete-wiki/{data.wiki.address}">Delete this wiki</a></li>
    </ul>
  {/if}
</div>

<style>
  form + h2, ul + h2 { margin-top: 52px; }
  .letterings { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 15rem), 1fr)); gap: 0 28px; }
  .letterings label { display: flex; gap: 12px; padding: 12px 0; border-top: 1px solid var(--line); cursor: pointer; min-width: 0; }
  .letterings label > span { min-width: 0; }
  input[type='radio'] { flex: none; width: 20px; height: 20px; margin: 5px 0 0; accent-color: var(--red); }
  .sample { display: block; font-size: 24px; }
  .letterings .help { display: block; }
  .permissions { max-width: 44rem; }
  .permission { display: grid; grid-template-columns: 11rem minmax(0, 1fr); gap: 4px 20px; align-items: start; padding: 10px 0; border-top: 1px solid var(--line); }
  .permission label { padding-top: 8px; font-weight: 650; }
  .saved { margin-top: 5px; padding: 4px 10px; background: var(--yellow); font-size: 15px; width: fit-content; }
  @media (max-width: 560px) { .permission { grid-template-columns: minmax(0, 1fr); } }
</style>
