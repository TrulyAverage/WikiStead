<script lang="ts">
  import Canvas from '#lib/look/Canvas.svelte'
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import Readers from '#lib/page/Readers.svelte'
  import { nameOf } from '#lib/page-path.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const { page } = $derived(data)
  const of = (action: string) => (form?.action === action ? form : null)
  const count = (number: number, one: string) => `${number} ${one}${number === 1 ? '' : 's'}`
</script>

<svelte:head><title>{page.title} (deleted)</title></svelte:head>

<div class="screen stack">
  <p><a href="/-/deleted">Deleted pages</a></p>
  <h1>{page.title}</h1>
  <form class="narrow stack" method="post" action="?/undelete" {@attach submit({ keep: true })}>
    <p>This page is deleted. Bringing it back restores its text and its whole history.</p>
    <Problem result={of('undelete')} fields={['address', 'viewers']} />
    <Field label="Address" name="address" value={of('undelete')?.values?.address ?? nameOf(page)} result={of('undelete')} required maxlength={151} autocomplete="off" />
    <button class="button">Bring back</button>
    <Readers result={of('undelete')} action="Bring back anyway" />
  </form>

  <section>
    <h2>The last version</h2>
    {#if data.body}<Canvas><PageBody {...data.body} /></Canvas>{:else}<p>A moderator hid this version.</p>{/if}
  </section>

  {#if page.mayRemove}
    <form class="narrow stack" method="post" action="?/remove" {@attach submit()}>
      <h2>Remove forever</h2>
      <p>This removes {count(page.revisions, 'version')} and {count(page.images, 'image')}. Nobody can bring them back.</p>
      <Problem result={of('remove')} fields={['title']} />
      <Field label="Type the title to confirm" name="title" result={of('remove')} required autocomplete="off" help={page.title} />
      <button class="button">Remove forever</button>
    </form>
  {/if}
</div>

<style>
  .screen { max-width: calc(64rem + 2 * var(--edge)); }
  section, section + form { margin-top: 44px; padding-top: 24px; border-top: 1px solid var(--line); }
  h2 { margin-bottom: 16px; }
</style>
