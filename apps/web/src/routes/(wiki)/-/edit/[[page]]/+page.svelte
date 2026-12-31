<script lang="ts">
  import { suggestPageName } from '@wikistead/core/page-names'
  import type { MarkupProblem } from '@wikistead/markup'
  import { onMount, tick, untrack } from 'svelte'
  import { beforeNavigate } from '$app/navigation'
  import Conflict from '#lib/edit/Conflict.svelte'
  import Images from '#lib/edit/Images.svelte'
  import { type Kept, draftsOf } from '#lib/edit/drafts.ts'
  import type { Editor } from '@wikistead/editor/code'
  import PreviewFrame from '#lib/edit/PreviewFrame.svelte'
  import Problems from '#lib/edit/Problems.svelte'
  import type { ELEMENTS } from '@wikistead/editor/samples'
  import Toolbar from '#lib/edit/Toolbar.svelte'
  import { LICENSE_NAMES } from '#lib/licenses.ts'
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import type { ConflictView, Draft } from '#lib/server/editing.ts'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  interface Preview { html: string; css: string; title: string; undescribed: number }
  const result = $derived(form as FormResult | null)
  const sent = () => (result?.values ?? result?.done?.values) as Draft | undefined
  const empty: Draft = { pageId: '', base: '', address: '', title: '', text: '', tags: '', summary: '' }

  let draft: Draft = $state(untrack(() => ({ ...empty, ...data.draft, ...sent() })))
  const existing = $derived(draft.pageId !== '')
  /** What the server had when this screen was opened. */
  const original: Draft = untrack(() => ({ ...empty, ...data.draft }))
  const same = (a: Draft, b: Draft) => (['address', 'title', 'text', 'tags', 'summary'] as const).every((name) => a[name] === b[name])

  let editor: Editor | null = $state.raw(null)
  let elements: typeof ELEMENTS = $state.raw([])
  let images: ReturnType<typeof Images> | null = $state.raw(null)
  /** Images added to a page that does not exist yet belong to the whole wiki. */
  const uploadPath = $derived(`/-/upload${existing ? `?page=${encodeURIComponent(draft.address)}` : ''}`)
  let found: MarkupProblem[] | null = $state(null)
  const problems = $derived(found ?? (result?.problem?.code === 'markup' ? result.problem.details.problems as MarkupProblem[] : []))
  let lost: string | null = $state(null)
  let preview = $derived((result?.done?.preview as Preview | undefined) ?? null)
  const conflict = $derived((result?.problem?.details.conflict as ConflictView | undefined) ?? null)

  /** Earlier unsaved work that the person has neither restored nor discarded yet. */
  let offers: Kept[] = $state.raw([])
  let kept = $state(true)
  let changed = false
  let leaving = false
  let ready = $state(false)

  const drafts = $derived(data.person && draftsOf(data.person.username, untrack(() => data.draft?.pageId || `new:${data.draft?.address ?? ''}`)))
  let storing: ReturnType<typeof setTimeout> | undefined

  function edited(): void {
    changed = true
    clearTimeout(storing)
    storing = setTimeout(store, 1000)
  }
  function store(): void {
    clearTimeout(storing)
    storing = undefined
    if (leaving) return
    kept = !drafts || drafts.write([...(changed ? [{ draft: current(), at: Date.now() }] : []), ...offers])
  }
  const current = (): Draft => ({ ...$state.snapshot(draft), text: editor?.text() ?? draft.text })

  function put(values: Draft): void {
    draft = { ...values }
    editor?.setText(values.text)
  }

  /** Puts earlier work into the form. What was there, if anything, is offered in its place. */
  function restore(offer: Kept): void {
    const now = current()
    offers = [...(changed && !same(now, original) ? [{ draft: now, at: Date.now() }] : []), ...offers.filter((other) => other !== offer)]
    put(offer.draft)
    changed = true
    store()
  }
  function discard(offer: Kept): void {
    offers = offers.filter((other) => other !== offer)
    store()
  }

  function host(element: HTMLElement) {
    let closed = false
    let close = () => {}
    void Promise.all([import('@wikistead/editor/code'), import('@wikistead/editor/samples'), import('#lib/edit/check.ts')]).then(([{ createEditor }, samples, { createChecker }]) => {
      if (closed) return
      const checker = createChecker((problems) => {
        found = problems
        editor?.show(problems)
      })
      const created = createEditor(element, {
        text: untrack(() => draft.text), label: 'Text', describedBy: 'Press Tab to leave the text.',
        image: (file) => images?.open(file),
        changed: () => {
          edited()
          checker.check(created.text())
        },
      })
      editor = created
      elements = samples.ELEMENTS
      if (document.activeElement?.id === 'text') created.focus()
      close = () => {
        checker.close()
        created.destroy()
      }
    })
    return () => {
      // Written while the editor still knows the text.
      if (storing !== undefined) untrack(store)
      closed = true
      close()
      editor = null
    }
  }

  onMount(() => {
    ready = true
    offers = drafts ? drafts.read().filter((older) => !same(older.draft, original) && !same(older.draft, draft)) : []
  })

  /** The address follows the title until someone writes one. */
  let follows = untrack(() => !draft.address)
  $effect(() => {
    if (follows && !existing) draft.address = draft.title ? suggestPageName(draft.title) : ''
  })

  const enhance = submit({
    keep: true,
    // Loading again could end in an error screen, if rights have changed, and take the text away.
    refresh: false,
    before: () => { lost = null },
    failed: (message) => {
      lost = message
      void tick().then(() => document.querySelector<HTMLElement>('main [role="alert"]')?.focus())
    },
    after: (answer) => {
      if (answer.type === 'redirect') {
        clearTimeout(storing)
        storing = undefined
        leaving = true
        drafts?.write(offers)
      }
      if (answer.type !== 'success') return
      const done = (answer.data as unknown as FormResult | undefined)?.done
      if (done?.resolved) put(done.values as Draft)
    },
  })

  beforeNavigate(({ cancel, willUnload }) => {
    if (leaving || !changed) return
    if (storing !== undefined) store()
    if (willUnload || !confirm('Leave without saving? Your browser keeps a copy of the text on this device.')) cancel()
  })

  const time = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' })
  const terms = $derived(LICENSE_NAMES[data.license])
  const heading = $derived(existing ? `Edit ${original.title || draft.title}` : 'Write a new page')
</script>

<svelte:head>
  <title>{heading}{data.wiki ? ` – ${data.wiki.name}` : ''}</title>
  <meta name="robots" content="noindex">
</svelte:head>

<div class="screen">
  {#if conflict}
    {@render lostMessage()}
    <Conflict {conflict} draft={sent() ?? draft} result={result?.action === 'resolve' ? result : null} {enhance} />
  {/if}

  {#if preview}
    <section class="preview" aria-labelledby="preview-title">
      <Notice status>
        <p>This is a preview. Nothing is saved yet.{#if preview.undescribed > 0}{' '}{preview.undescribed === 1 ? '1 image has no description' : `${preview.undescribed} images have no description`} for people who cannot see {preview.undescribed === 1 ? 'it' : 'them'}.{/if}</p>
        {#if ready}<button type="button" class="button quiet" onclick={() => { preview = null }}>Back to writing</button>{/if}
      </Notice>
      <h1 id="preview-title" tabindex="-1" {@attach (heading) => heading.focus()}>{preview.title || 'No title yet'}</h1>
      <PreviewFrame><PageBody html={preview.html} css={preview.css} /></PreviewFrame>
    </section>
  {/if}

  <form class="stack" method="post" action="?/save" enctype="multipart/form-data" hidden={conflict !== null || (preview !== null && ready)} {@attach enhance} oninput={edited}
    onformdata={(event) => { if (editor) event.formData.set('text', editor.text()) }}>
    <h1>{heading}</h1>
    {#if offers.length > 0}
      <Notice>
        <p>You have unsaved work from an earlier visit.</p>
        <ul aria-label="Unsaved work">
          {#each offers as offer (offer)}
            <li>
              <span>{time.format(offer.at)}, {offer.draft.text.length.toLocaleString('en-GB')} {offer.draft.text.length === 1 ? 'character' : 'characters'}</span>
              <button type="button" class="button" onclick={() => restore(offer)}>Restore</button>
              <button type="button" class="button quiet" onclick={() => discard(offer)}>Discard</button>
            </li>
          {/each}
        </ul>
      </Notice>
    {/if}
    {#if !kept}<Notice status><p>Your browser is not keeping a copy of this text. Save before you close this tab.</p></Notice>{/if}
    {#if !conflict}{@render lostMessage()}{/if}
    {#if result?.problem?.code === 'signed-out'}
      <div class="lost" role="alert" tabindex="-1">
        <p>You are signed out. Your text is still here. <a href={data.signIn} target="_blank">Sign in in a new tab</a>, then come back and save again.</p>
      </div>
    {:else}
      <Problem {result} fields={['address', 'title', 'tags', 'summary']} />
    {/if}
    {#if result?.done?.resolved}<Notice status><p>This is the text with your choices. Look it over, then save it.</p></Notice>{/if}

    <input type="hidden" name="pageId" value={draft.pageId}>
    <input type="hidden" name="base" value={draft.base}>
    <div class="top">
      <Field label="Title" name="title" bind:value={draft.title} {result} required maxlength={200} autocomplete="off" />
      {#if existing}
        <input type="hidden" name="address" value={draft.address}>
      {:else}
        <Field label="Address" name="address" bind:value={draft.address} {result} required maxlength={151} autocomplete="off"
          oninput={() => { follows = false }} help="Put a category in front with a colon, such as guide:first-steps." />
      {/if}
    </div>

    <div>
      {#if editor}<p class="label" id="text-label">Text</p>{:else}<label class="label" for="text">Text</label>{/if}
      {#if editor}<Toolbar {editor} {elements} image={() => images?.open()} />{/if}
      <div class="code" {@attach host}></div>
      <textarea class="input" id="text" name="text" rows="20" hidden={editor !== null} aria-invalid={problems.length > 0 ? 'true' : undefined} bind:value={draft.text}></textarea>
      <Problems {problems} goTo={editor ? ({ line, column }) => editor!.goTo(line, column) : undefined} />
      <p class="help">
        Pages are written in Markdown. <a href="/guide" target="_blank">How to write here</a>
        {#if !editor && data.mayUpload}<a href={uploadPath} target="_blank">Add an image</a>{/if}
      </p>
    </div>

    <div class="top">
      <Field label="Tags" name="tags" bind:value={draft.tags} {result} autocomplete="off" help="Separate them with commas." />
      <Field label="What you changed" name="summary" bind:value={draft.summary} {result} maxlength={300} autocomplete="off" help="One line for the history. You can leave it empty." />
    </div>
    <p class="help">
      {#if terms.url}By saving, you agree that others may use your text under <a href={terms.url} target="_blank" rel="license">{terms.name}</a>.
      {:else}By saving, you let this wiki show your text. Apart from that, you keep all rights to it.{/if}
    </p>
    <div class="actions">
      <button class="button">Save</button>
      <button class="button quiet" formaction="?/preview" formnovalidate>Preview</button>
    </div>
  </form>
  {#if editor}<Images bind:this={images} {editor} mayUpload={data.mayUpload} action={uploadPath} {existing} />{/if}
</div>

{#snippet lostMessage()}
  {#if lost}<p class="lost" role="alert" tabindex="-1">{lost} Your text is still here.</p>{/if}
{/snippet}

<style>
  .screen { max-width: calc(72rem + 2 * var(--edge)); }
  .top { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: 20px 32px; }
  textarea { display: block; min-height: 22rem; font: 15px/1.6 ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace; resize: vertical; }
  textarea[hidden] { display: none; }
  form[hidden] { display: none; }
  ul { margin: 12px 0 0; padding: 0; list-style: none; }
  li { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
  li + li { margin-top: 10px; }
  li span { flex: 1 1 14rem; }
  .help { margin-top: 8px; }
  .lost { padding: 12px 16px; border: 2px solid var(--red); color: var(--red); font-weight: 600; }
  .preview { margin-bottom: 48px; }
  .preview h1 { margin: 28px 0 20px; padding-bottom: 14px; border-bottom: 1px solid var(--line); }
  .preview h1:focus { outline: none; }
</style>
