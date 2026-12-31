<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import Readers from '#lib/page/Readers.svelte'
  import { nameOf, pagePath } from '#lib/page-path.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form?.action === 'rename' ? form : null)
</script>

<svelte:head><title>Rename {data.page.title}</title></svelte:head>

<div class="screen stack">
  <form class="narrow stack" method="post" action="?/rename" {@attach submit({ keep: true })}>
    <h1>Rename {data.page.title}</h1>
    <p>This changes the address of the page. Its title is changed by editing it.</p>
    <Problem {result} fields={['address', 'summary', 'viewers']} />
    <input type="hidden" name="pageId" value={data.page.id}>
    <Field label="New address" name="address" value={result?.values?.address ?? nameOf(data.page)} {result} required maxlength={151} autocomplete="off" help="A category goes in front with a colon, such as guide:first-steps." />
    <label class="check"><input type="checkbox" name="keep" checked={!result || result.values?.keep === 'on'}> Lead from the old address to the new one</label>
    <Field label="Reason" name="summary" value={result?.values?.summary ?? ''} {result} maxlength={300} autocomplete="off" />
    <div class="actions">
      <button class="button">Rename</button>
      <a class="button quiet" href={pagePath(data.page)}>Cancel</a>
    </div>
    <Readers {result} action="Rename anyway" />
  </form>

  {#if data.oldAddresses.length > 0}
    <section class="narrow">
      <h2>Old addresses</h2>
      <p>These lead to the page. Another page can use an address once it is removed here.</p>
      <Problem result={form?.action === 'forget' ? form : null} />
      <ul>
        {#each data.oldAddresses as address (nameOf(address))}
          <li>
            <span>{nameOf(address)}</span>
            <form method="post" action="?/forget" {@attach submit()}>
              <input type="hidden" name="pageId" value={data.page.id}>
              <button class="button link" name="address" value={nameOf(address)} aria-label="Remove {nameOf(address)}">Remove</button>
            </form>
          </li>
        {/each}
      </ul>
    </section>
  {/if}
</div>

<style>
  section { margin-top: 52px; }
  ul { margin: 14px 0 0; padding: 0; list-style: none; }
  li { display: flex; gap: 20px; justify-content: space-between; padding: 9px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
</style>
