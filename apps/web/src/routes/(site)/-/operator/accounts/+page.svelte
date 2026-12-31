<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import Suspend from '#lib/moderate/Suspend.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const account = $derived(data.account)
  const name = $derived(account ? encodeURIComponent(account.username) : '')
  const accountPath = (name: string) => `/-/operator/accounts?name=${encodeURIComponent(name)}`
  const others = (address: string) => account?.sharedWith.filter((other) => other.address === address) ?? []
</script>

<svelte:head><title>Accounts – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>Accounts</h1>
  <form class="find">
    <label>Username or email address <input class="input" name="name" value={data.name} autocomplete="off" autocapitalize="none" spellcheck="false" size="24" required></label>
    <button class="button quiet">Find</button>
  </form>
  <Problem result={form} fields={['reason']} />
  {#if account}
    <h2>{account.username}</h2>
    {#if account.deleted}<p>This account was deleted. What the person wrote stays.</p>{/if}
    <dl>
      <div><dt>Created</dt><dd><Day date={account.createdAt} /></dd></div>
      {#if account.email}<div><dt>Email</dt><dd>{account.email}{account.verified ? '' : ', not confirmed'}</dd></div>{/if}
    </dl>
    {#if account.suspended}
      <Notice>
        <p>Suspended since <Day date={account.suspended.at} />. Reason: {account.suspended.reason}</p>
        <form method="post" action="?/resume&name={name}" {@attach submit()}>
          <input type="hidden" name="account" value={account.accountId}>
          <button class="button">Lift the suspension</button>
        </form>
      </Notice>
    {/if}

    <h3>Network addresses in the last 90 days</h3>
    {#if account.addresses.length === 0}<p>None were noted.</p>{/if}
    <ul>
      {#each account.addresses as { address, days } (address)}
        <li>
          <p><b>{address}</b>, {days.length === 1 ? 'on one day' : `on ${days.length} days`}, last on <Day date={new Date(days[0]!)} /></p>
          {#if others(address).length > 0}
            <p>Also used by {#each others(address) as { username }, index (username)}{index > 0 ? ', ' : ''}<a href={accountPath(username)}>{username}</a>{/each}</p>
          {/if}
        </li>
      {/each}
    </ul>
    <p class="help">People in the same home, school or mobile network can have the same address.</p>

    {#if account.operator}
      <p>This is an operator. Before the account can be suspended, run <code>pnpm operator remove {account.username}</code> on the server.</p>
    {:else if !account.suspended && !account.deleted}
      <Suspend what="account" id={account.accountId} action="?/suspend&name={name}" result={form}>
        <p>The person is signed out everywhere and cannot sign in again until you lift the suspension. When they try, they see the reason. What they wrote stays.</p>
        {#if account.onlyOwnerOf.length > 0}
          <p>These wikis have no other owner, so nobody can change their settings in the meantime:</p>
          <ul>{#each account.onlyOwnerOf as wiki (wiki.address)}<li><a href="/-/operator/wikis?address={encodeURIComponent(wiki.address)}">{wiki.name}</a></li>{/each}</ul>
        {/if}
      </Suspend>
    {/if}
  {:else if data.name.trim()}
    <p>There is no account with this name or address.</p>
  {/if}
</div>

<style>
  .find { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
  label { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; max-width: 100%; font-weight: 650; }
  .input { width: auto; max-width: 100%; font-weight: 400; }
  dl > div { display: flex; gap: 12px; padding: 6px 0; border-top: 1px solid var(--line); }
  dt { flex: 0 0 6rem; color: var(--faint); }
  dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
  ul { padding: 0; list-style: none; }
  li { padding: 8px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
</style>
