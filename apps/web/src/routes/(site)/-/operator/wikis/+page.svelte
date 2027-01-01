<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import Suspend from '#lib/moderate/Suspend.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const wiki = $derived(data.found)
  const url = $derived(wiki && (data.single ? '/' : `${data.protocol}//${wiki.address}.${data.host}`))
  const accountPath = (name: string) => `/-/operator/accounts?name=${encodeURIComponent(name)}`
</script>

<svelte:head><title>Wikis – WikiStead</title></svelte:head>

<div class="screen stack">
  <h1>Wikis</h1>
  <form class="find">
    <label>Address <input class="input" name="address" value={data.address} autocomplete="off" autocapitalize="none" spellcheck="false" size="20" required></label>
    <button class="button quiet">Find</button>
  </form>
  <Problem result={form} fields={['reason']} />
  {#if wiki}
    <h2><a href={url}>{wiki.name}</a></h2>
    <dl>
      <div><dt>Created</dt><dd><Day date={wiki.createdAt} />{' '}by {#if wiki.createdBy}<a href={accountPath(wiki.createdBy)}>{wiki.createdBy}</a>{:else}a deleted account{/if}</dd></div>
      <div><dt>Owners</dt><dd>{#each wiki.owners as name, index (name)}{index > 0 ? ', ' : ''}<a href={accountPath(name)}>{name}</a>{:else}None{/each}</dd></div>
      <div><dt>Members</dt><dd>{wiki.members}</dd></div>
      <div><dt>Pages</dt><dd>{wiki.pages}</dd></div>
    </dl>
    {#if wiki.deleted}
      <Notice>
        <p>{wiki.deleted.reason ? `Deleted by an operator. Reason: ${wiki.deleted.reason}` : 'Deleted by an owner.'} It is removed for good on <Day date={wiki.deleted.until} />.</p>
        {#if wiki.deleted.reason}
          <form method="post" action="?/keep&address={encodeURIComponent(wiki.address)}" {@attach submit()}>
            <input type="hidden" name="wiki" value={wiki.id}>
            <button class="button">Bring the wiki back</button>
          </form>
        {/if}
      </Notice>
    {:else if wiki.suspended}
      <Notice>
        <p>Suspended since <Day date={wiki.suspended.at} />. Reason: {wiki.suspended.reason}</p>
        <form method="post" action="?/resume&address={encodeURIComponent(wiki.address)}" {@attach submit()}>
          <input type="hidden" name="wiki" value={wiki.id}>
          <button class="button">Lift the suspension</button>
        </form>
      </Notice>
    {:else if wiki.status === 'pending'}
      <p>This wiki waits for approval on the <a href="/-/operator">overview</a>.</p>
    {:else}
      <Suspend what="wiki" id={wiki.id} action="?/suspend&address={encodeURIComponent(wiki.address)}" result={form?.action === 'suspend' ? form : null}>
        <p>Nobody can read or change the wiki while it is suspended, and its images do not load. Nothing is deleted. Members see the reason.</p>
      </Suspend>
    {/if}
    {#if wiki.cssOff}
      <Notice>
        <p>The CSS of its themes is switched off since <Day date={wiki.cssOff.at} />. Reason: {wiki.cssOff.reason}</p>
        <form method="post" action="?/switchCssOn&address={encodeURIComponent(wiki.address)}" {@attach submit()}>
          <input type="hidden" name="wiki" value={wiki.id}>
          <button class="button">Switch the CSS on again</button>
        </form>
      </Notice>
    {:else if wiki.status !== 'restoring'}
      <form class="narrow stack" method="post" action="?/switchCssOff&address={encodeURIComponent(wiki.address)}" {@attach submit()}>
        <h2>Switch off CSS</h2>
        <p>Use this if a theme makes pages unreadable or misleads people. Themes keep their colors and layout, and nothing that someone wrote is deleted. Admins see the reason.</p>
        <input type="hidden" name="wiki" value={wiki.id}>
        <Field label="Reason for switching off CSS" name="reason" value={form?.action === 'switchCssOff' ? form.values?.reason : ''} result={form?.action === 'switchCssOff' ? form : null} required maxlength={300} autocomplete="off" />
        <button class="button">Switch off CSS</button>
      </form>
    {/if}
    {#if wiki.exportRefused}
      <Notice>
        <p>The owners may not export this wiki. Reason: {wiki.exportRefused.reason}</p>
        <form method="post" action="?/allowExport&address={encodeURIComponent(wiki.address)}" {@attach submit()}>
          <input type="hidden" name="wiki" value={wiki.id}>
          <button class="button">Allow exports</button>
        </form>
      </Notice>
    {:else}
      <form class="narrow stack" method="post" action="?/refuseExport&address={encodeURIComponent(wiki.address)}" {@attach submit()}>
        <h2>Refuse exports</h2>
        <p>Owners can download an archive of their wiki at any time, also while it is suspended or deleted. Refuse this if the content must not go anywhere else. Archives that exist are removed.</p>
        <input type="hidden" name="wiki" value={wiki.id}>
        <Field label="Reason for refusing exports" name="reason" value={form?.action === 'refuseExport' ? form.values?.reason : ''} result={form?.action === 'refuseExport' ? form : null} required maxlength={300} autocomplete="off" />
        <button class="button">Refuse exports</button>
      </form>
    {/if}
    {#if wiki.status !== 'restoring'}
      <form class="narrow stack" method="post" action="?/delete&address={encodeURIComponent(wiki.address)}" {@attach submit()}>
        <h2>Delete this wiki</h2>
        <p>It closes at once and is removed for good after 14 days. Until then only an operator can bring it back. Owners can export it in that time, unless you refuse that.</p>
        <input type="hidden" name="wiki" value={wiki.id}>
        <Field label="Reason for deleting it" name="reason" value={form?.action === 'delete' ? form.values?.reason : ''} result={form?.action === 'delete' ? form : null} required maxlength={300} />
        <label class="now"><input type="checkbox" name="now"> Remove it for good right now. This cannot be undone.</label>
        <button class="button">Delete wiki</button>
      </form>
    {/if}
  {:else if form?.done?.now}
    <Notice status><p>The wiki is removed.</p></Notice>
  {:else if data.address.trim()}
    <p>There is no wiki at this address.</p>
  {/if}
</div>

<style>
  .find { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; }
  .find label { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: center; max-width: 100%; font-weight: 650; }
  .now { display: flex; gap: 10px; align-items: baseline; }
  .input { width: auto; max-width: 100%; font-weight: 400; }
  dl > div { display: flex; gap: 12px; padding: 6px 0; border-top: 1px solid var(--line); }
  dt { flex: 0 0 6rem; color: var(--faint); }
  dd { min-width: 0; margin: 0; overflow-wrap: anywhere; }
</style>
