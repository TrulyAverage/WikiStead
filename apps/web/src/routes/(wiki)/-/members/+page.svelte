<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { ROLE_NAMES } from '#lib/roles.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
  const about = (...actions: string[]) => (form && actions.includes(form.action) ? form : null)
  const invited = $derived(about('invite')?.done)
  const next = $derived(new URLSearchParams({ ...(data.search ? { search: data.search } : {}), after: data.next ?? '' }))
</script>

<svelte:head><title>Members – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Members</h1>

  <Problem result={about('accept', 'decline', 'role', 'cancel')} />
  {#each data.requests as request (request.accountId)}
    <Notice>
      <p><b>{request.username}</b> asks to join.{#if request.message}&nbsp;“{request.message}”{/if}</p>
      <form class="actions" method="post" {@attach submit()}>
        <input type="hidden" name="account" value={request.accountId}>
        <button class="button" formaction="?/accept" aria-label="Accept {request.username}">Accept</button>
        <button class="button quiet" formaction="?/decline" aria-label="Decline {request.username}">Decline</button>
      </form>
    </Notice>
  {/each}
  {#if data.former.length > 0}
    <section class="former stack" aria-labelledby="former">
      <h2 id="former">People from before</h2>
      <p>These people had a role when the archive of this wiki was made. They do not have one here. <a href="#invite">Send an invitation</a> to those who should come back.</p>
      <ul>{#each data.former as { name, role }, index (index)}<li><span><bdi>{name}</bdi>, {ROLE_NAMES[role]}</span></li>{/each}</ul>
      <form method="post" action="?/former" {@attach submit()}><button class="button quiet">Do not show this again</button></form>
    </section>
  {/if}
  {#if about('role')?.done}<p role="status">The role of {form?.done?.username} is changed.</p>{/if}

  <form class="search" method="get" role="search">
    <div>
      <label class="label" for="search">Find a member</label>
      <input class="input" id="search" name="search" type="search" value={data.search} autocapitalize="none" spellcheck="false">
    </div>
    <button class="button quiet">Search</button>
  </form>

  {#if data.members.length > 0}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="scroll" role="region" aria-label="Members" tabindex="0">
      <table>
        <thead>
          <tr>
            <th scope="col">Name</th><th scope="col">Role</th><th scope="col">Joined</th>
            {#if data.manages}<th scope="col"><span class="hidden">Remove</span></th>{/if}
          </tr>
        </thead>
        <tbody>
          {#each data.members as member (member.accountId)}
            <tr>
              <td><a href="/-/person/{member.username}">{member.username}</a>{member.accountId === data.own ? ' (you)' : ''}</td>
              <td>
                {#if member.mayGive.length > 0}
                  <form class="role" method="post" action="?/role" {@attach submit({ keep: true })}>
                    <input type="hidden" name="account" value={member.accountId}>
                    <input type="hidden" name="username" value={member.username}>
                    <select class="select" name="role" aria-label="Role of {member.username}" value={member.role}>
                      {#each member.mayGive as role (role)}<option value={role} selected={role === member.role}>{ROLE_NAMES[role]}</option>{/each}
                    </select>
                    <button class="button quiet" aria-label="Save role of {member.username}">Save</button>
                  </form>
                {:else}
                  {ROLE_NAMES[member.role]}
                {/if}
              </td>
              <td><Day date={member.joinedAt} /></td>
              {#if data.manages}
                <td>
                  {#if member.mayRemove && member.accountId !== data.own}
                    <a href="/-/members/remove?account={member.accountId}" aria-label="Remove {member.username}">Remove</a>
                  {/if}
                </td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    {#if data.next}<a class="button quiet" href="?{next}">Show more</a>{/if}
  {:else}
    <p>Nobody found.</p>
  {/if}

  {#if data.moderates}
    <h2 id="invite">Invite someone</h2>
    <form class="narrow stack" method="post" action="?/invite" {@attach submit()}>
      {#if invited}
        <Notice status>
          <div class="link">
            <p>{invited.mailed ? `The invitation is on its way to ${invited.email}. You can also pass on this link yourself.`
              : invited.email ? 'The mail could not be sent. Pass on this link yourself.' : 'Pass on this link. It is shown only once.'}</p>
            <input class="input" type="text" readonly value={invited.url} aria-label="Invitation link" onfocus={(event) => event.currentTarget.select()}>
          </div>
        </Notice>
      {/if}
      <Problem result={about('invite')} fields={['email']} />
      <p>An invitation is a link that lets one person in as a member. It works for 7 days.</p>
      <Field label="Email address (optional)" name="email" type="email" value={about('invite')?.values?.email} result={about('invite')}
        help="Leave this empty to get a link you can send yourself." autocomplete="off" />
      <button class="button">Create invitation</button>
    </form>
    {#if data.invitations.length > 0}
      <h3>Open invitations</h3>
      <ul>
        {#each data.invitations as invitation (invitation.id)}
          <li>
            <span>{invitation.email ?? 'Link'}, by {invitation.invitedBy}, until <Day date={invitation.expiresAt} /></span>
            <form method="post" action="?/cancel" {@attach submit()}>
              <input type="hidden" name="invitation" value={invitation.id}>
              <button class="button link" aria-label="Cancel invitation {invitation.email ?? 'link'} by {invitation.invitedBy}">Cancel</button>
            </form>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</div>

<style>
  .search, .role { display: flex; gap: 8px; align-items: end; }
  .search { max-width: 30rem; }
  .search div { flex: 1; min-width: 0; }
  .role { align-items: center; }
  .role .button { padding: 6px 12px; }
  td, th { white-space: nowrap; }
  .link { width: 100%; }
  .link .input { margin-top: 10px; }
  .former { padding: 16px 20px; border: 2px solid var(--ink); }
  .former h2 { margin: 0; }
  ul { padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; gap: 4px 20px; padding: 8px 0; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; }
</style>
