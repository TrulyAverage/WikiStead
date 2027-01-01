<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { ROLE_NAMES } from '#lib/roles.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const STATUS = { pending: 'waiting for approval', suspended: 'suspended', restoring: 'being restored', deleted: 'deleted', active: '' }
  const about = (action: string) => (form?.action === action ? form : null)
</script>

<svelte:head><title>Your account – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>{data.details.username}</h1>

  {#if about('resend')?.done}<Notice status><p>We sent the mail again to {data.details.email}.</p></Notice>
  {:else if data.message === 'welcome'}<Notice status><p>Your account is ready. We sent a link to {data.details.email}. Open it to confirm the address.</p></Notice>
  {:else if data.message === 'confirmed'}<Notice status><p>Your email address is confirmed.</p></Notice>{/if}
  {#if data.message === 'mail-failed' && !form}
    <Problem result={{ action: '', problem: { code: '', message: 'Your account is ready, but the mail could not be sent. Try sending it again in a few minutes.', details: {} } }} />
  {/if}
  <Problem result={about('resend')} />

  <h2>Your wikis</h2>
  {#if data.wikis.length > 0}
    <div class="scroll">
      <table>
        <thead><tr><th scope="col">Name</th><th scope="col">Your role</th><th scope="col">For owners</th></tr></thead>
        <tbody>
          {#each data.wikis as wiki (wiki.address)}
            <tr>
              <td>
                {#if wiki.deleted}{wiki.name} <span class="faint">(deleted, gone for good on <Day date={wiki.deleted.until} />)</span>
                {:else}<a href={wiki.url}>{wiki.name}</a>{#if wiki.status !== 'active'} <span class="faint">({STATUS[wiki.status]})</span>{/if}{/if}
              </td>
              <td>{ROLE_NAMES[wiki.role]}</td>
              <td>
                {#if wiki.role === 'owner' && wiki.status !== 'restoring'}<a href="/-/export/{wiki.address}" aria-label="Export {wiki.name}">Export</a>{/if}
                {#if wiki.role === 'owner' && (wiki.status === 'active' || wiki.status === 'pending' || wiki.deleted)}
                  <a href="/-/delete-wiki/{wiki.address}" aria-label="{wiki.deleted ? 'Bring back' : 'Delete'} {wiki.name}">{wiki.deleted ? 'Bring back' : 'Delete'}</a>
                {/if}
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <p>You have not joined a wiki yet.</p>
  {/if}
  {#if !data.singleWiki}
    <p class="actions"><a class="button quiet" href="/-/create">Create a wiki</a> <a class="button quiet" href="/-/restore">Restore a wiki</a></p>
  {/if}

  <h2>Email address</h2>
  <form class="narrow stack" method="post" action="?/email" {@attach submit({ keep: true })}>
    <p>{data.details.email}{data.details.verified ? '' : ' (not confirmed yet)'}</p>
    {#if about('email')?.done}<Notice status><p>We sent a link to {form?.done?.email}. The address changes once you open it.</p></Notice>{/if}
    <Problem result={about('email')} fields={['email', 'current']} />
    <Field label="New email address" name="email" type="email" value={about('email')?.values?.email} result={about('email')} autocomplete="email" required />
    <Field label="Your password" name="current" type="password" result={about('email')} autocomplete="current-password" required />
    <button class="button">Change address</button>
  </form>

  <h2>Password</h2>
  <form class="narrow stack" method="post" action="?/password" {@attach submit()}>
    {#if about('password')?.done}<Notice status><p>Your password is changed, and every other device is signed out.</p></Notice>{/if}
    <Problem result={about('password')} fields={['password', 'current']} />
    <input class="hidden" type="text" name="username" value={data.details.username} autocomplete="username" readonly tabindex="-1" aria-hidden="true">
    <Field label="Current password" name="current" type="password" result={about('password')} autocomplete="current-password" required />
    <Field label="New password" name="password" type="password" result={about('password')} help="At least 10 characters."
      autocomplete="new-password" required minlength={10} maxlength={200} />
    <button class="button">Change password</button>
  </form>

  <h2>Signed-in devices</h2>
  <form class="stack" method="post" action="?/others" {@attach submit()}>
    {#if about('others')?.done}<Notice status><p>Every other device is signed out.</p></Notice>{/if}
    <ul>
      {#each data.sessions as session (session.id)}
        <li>Since <Day date={session.createdAt} />{session.here ? ', this device' : ''}</li>
      {/each}
    </ul>
    {#if data.sessions.length > 1}<button class="button quiet">Sign out the other devices</button>{/if}
  </form>

  <h2>Leaving</h2>
  <p><a href="/-/account/delete">Delete your account</a></p>
</div>

<style>
  ul { padding-left: 20px; }
</style>
