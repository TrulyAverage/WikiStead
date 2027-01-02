<script lang="ts">
  import { suggestPageName } from '@wikistead/core/page-names'
  import { allValues } from '@wikistead/theme'
  import '@wikistead/editor/editing.css'
  import { onMount, tick, untrack } from 'svelte'
  import { beforeNavigate } from '$app/navigation'
  import Conflict from '#lib/edit/Conflict.svelte'
  import Images from '#lib/edit/Images.svelte'
  import { type Kept, draftsOf } from '#lib/edit/drafts.ts'
  import type { Found } from '#lib/edit/check.ts'
  import PreviewFrame from '#lib/edit/PreviewFrame.svelte'
  import Problems from '#lib/edit/Problems.svelte'
  import ThemeField from '#lib/edit/ThemeField.svelte'
  import Toolbar from '#lib/edit/Toolbar.svelte'
  import { type Mode, Writing } from '#lib/edit/writing.svelte.ts'
  import { LICENSE_NAMES } from '#lib/licenses.ts'
  import Canvas from '#lib/look/Canvas.svelte'
  import Field from '#lib/look/Field.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import type { ConflictView, Draft } from '#lib/server/editing.ts'
  import type { FormResult } from '#lib/server/forms.ts'
  import { useElements } from '#lib/look/elements.ts'
  import { editing } from '#lib/look/theme.svelte.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  interface Preview { html: string; css: string; sheets: string[]; title: string; undescribed: number }
  const result = $derived(form as FormResult | null)
  const sent = () => (result?.values ?? result?.done?.values) as Draft | undefined
  const empty: Draft = { pageId: '', base: '', own: '', address: '', title: '', text: '', tags: '', theme: '', summary: '' }

  let draft: Draft = $state(untrack(() => ({ ...empty, ...data.draft, ...sent() })))
  const existing = $derived(draft.pageId !== '')
  /** What the server had when this screen was opened. */
  const original: Draft = untrack(() => ({ ...empty, ...data.draft }))
  const same = (a: Draft, b: Draft) => (['address', 'title', 'text', 'tags', 'theme', 'summary'] as const).every((name) => (a[name] ?? '') === (b[name] ?? ''))

  const writing = new Writing({
    page: original.address,
    changed: edited, pick, image: (file) => images?.open(file), title: () => void panel?.show('title'), note: () => void panel?.show('note'), link: () => link?.open(),
  })
  let link: ReturnType<NonNullable<typeof writing.parts>['Link']> | null = $state.raw(null)
  let panel: ReturnType<NonNullable<typeof writing.parts>['Settings']> | null = $state.raw(null)
  let images: ReturnType<typeof Images> | null = $state.raw(null)
  /** Images added to a page that does not exist yet belong to the whole wiki. */
  const uploadPath = $derived(`/-/upload${existing ? `?page=${encodeURIComponent(draft.address)}` : ''}`)
  /** The theme the page will have. It is shown on the page here, before anything is saved. */
  const chosen = $derived(data.themes?.themes.find(({ id }) => id === draft.theme))
  $effect(() => {
    if (data.themes) editing.css = chosen?.versionId ?? data.themes.usual.look.css
    return () => { editing.css = undefined }
  })
  // Whoever turned the theme off does not want the looks of elements either.
  const sheets = $derived(data.look?.plain || writing.mode !== 'visual' ? '' : writing.sheets.join(' '))
  $effect(() => (sheets ? useElements(sheets.split(' ')) : undefined))
  const paper = $derived(data.look?.plain ? '#ffffff' : chosen ? String(allValues(chosen.values).paper) : data.themes?.usual.look.paper ?? '#ffffff')
  const problems = $derived(writing.problems ?? (result?.problem?.code === 'markup' ? result.problem.details.problems as Found[] : []))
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

  /** Fields of the page itself. The editors tell about changes on their own, and dialogs may be closed again. */
  function typed(event: Event): void {
    if (!(event.target as Element).closest('dialog, [data-editor]')) edited()
  }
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
  const current = (): Draft => ({ ...$state.snapshot(draft), text: writing.mode ? writing.text() : draft.text })

  function put(values: Draft): void {
    // What a browser kept from before there were themes has none.
    draft = { ...empty, ...values }
    void writing.put(values.text)
  }

  /** Puts earlier work into the form. What was there, if anything, is offered in its place. */
  function restore(offer: Kept): void {
    const now = current()
    offers = [...(changed && !same(now, original) ? [{ draft: now, at: Date.now() }] : []), ...offers.filter((other) => other !== offer)]
    // Whatever waits is on this screen, too, so the person knows what they are replacing.
    put({ ...offer.draft, own: original.own })
    changed = true
    store()
  }
  function discard(offer: Kept): void {
    offers = offers.filter((other) => other !== offer)
    store()
  }

  function host(element: HTMLElement) {
    const visual = element.querySelector<HTMLElement>('.ws-area')!
    const code = element.lastElementChild as HTMLElement
    void untrack(() => writing.start({ visual, code }, () => draft.text))
    return () => {
      // Written while the editor still knows the text.
      if (storing !== undefined) untrack(store)
      writing.close()
    }
  }

  /** Adds what needs an image to begin with. */
  function pick(kind: 'image' | 'gallery'): void {
    images?.open(undefined, kind === 'gallery' ? (image) => void insertImage(image, false, true) : undefined)
  }

  async function insertImage({ name, description }: { name: string; description: string }, quiet: boolean, inGallery = false): Promise<void> {
    if (writing.mode === 'code') {
      const { imageMarkup } = await import('@wikistead/markup')
      return writing.code!.insertBlock(imageMarkup(name, description), { quiet })
    }
    const { insertNodes } = await import('@wikistead/editor')
    const image = { type: 'image', settings: { file: name, ...(description ? { alt: description } : {}) } }
    const command = insertNodes([inGallery ? { type: 'gallery', children: [image] } : image], { keepSelection: quiet })
    if (quiet) command(writing.visual!.view.state, writing.visual!.view.dispatch)
    else writing.visual!.run(command)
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

  const MODES: { mode: Mode; name: string }[] = [{ mode: 'visual', name: 'Visual' }, { mode: 'code', name: 'Code' }]
  const time = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short' })
  const terms = $derived(LICENSE_NAMES[data.license])
  const waits = $derived(data.standing?.waits ?? false)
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
      <PreviewFrame><Canvas><PageBody html={preview.html} css={preview.css} sheets={preview.sheets} /></Canvas></PreviewFrame>
    </section>
  {/if}

  <form class="stack" method="post" action="?/save" enctype="multipart/form-data" hidden={conflict !== null || (preview !== null && ready)} {@attach enhance} oninput={typed}
    onformdata={(event) => { if (writing.mode) event.formData.set('text', writing.text()) }}>
    <h1>{heading}</h1>
    {#if waits && data.standing}
      <Notice>
        <p>Your first {data.standing.needed === 1 ? 'change' : `${data.standing.needed} changes`} on this wiki {data.standing.needed === 1 ? 'is' : 'are'} checked by a moderator before others see {data.standing.needed === 1 ? 'it' : 'them'}.{#if data.standing.approved > 0}{' '}So far {data.standing.approved} {data.standing.approved === 1 ? 'is' : 'are'} approved.{/if}</p>
      </Notice>
    {/if}
    {#if offers.length > 0}
      <Notice>
        <p>You have unsaved work from an earlier visit.</p>
        <ul aria-label="Unsaved work">
          {#each offers as offer (offer)}
            <li>
              <span>{time.format(offer.at)}, {offer.draft.text.length.toLocaleString('en-GB')} {offer.draft.text.length === 1 ? 'character' : 'characters'}</span>
              <button type="button" class="button" disabled={writing.busy} onclick={() => restore(offer)}>Restore</button>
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
      <Problem {result} fields={['address', 'title', 'tags', 'theme', 'summary']} />
    {/if}
    {#if result?.done?.resolved}<Notice status><p>This is the text with your choices. Look it over, then save it.</p></Notice>{/if}

    <input type="hidden" name="pageId" value={draft.pageId}>
    <input type="hidden" name="base" value={draft.base}>
    <input type="hidden" name="own" value={draft.own}>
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
      <div class="head">
        {#if writing.mode}
          <p class="label">Text</p>
          <div class="switch" role="group" aria-label="Editor">
            {#each MODES as { mode, name } (mode)}
              <button type="button" aria-pressed={writing.mode === mode} onclick={() => writing.switchTo(mode)}>{name}</button>
            {/each}
          </div>
        {:else}<label class="label" for="text">Text</label>{/if}
      </div>
      <p class="note" role="status">{writing.note}</p>
      <p class="hidden" role="status" aria-label="What moved">{writing.said}</p>
      <div inert={writing.busy} data-editor>
        {#if writing.mode === 'code'}<Toolbar editor={writing.code!} elements={writing.elements} image={() => images?.open()} />{/if}
        <div class={{ sides: writing.mode === 'visual' }}>
          <div class="text">
            {#if writing.mode === 'visual' && writing.parts}<writing.parts.VisualToolbar {writing} {pick} link={() => link?.open()} settings={() => panel?.show()} />{/if}
            <div {@attach host}>
              <div class="canvas" hidden={writing.mode !== 'visual'}><div class="ws-area ws-stage"></div></div>
              <div hidden={writing.mode !== 'code'}></div>
            </div>
            {#if writing.mode === 'visual' && writing.parts}<writing.parts.InsertList {writing} /><writing.parts.Link bind:this={link} {writing} />{/if}
          </div>
          {#if writing.mode === 'visual' && writing.parts}<writing.parts.Settings bind:this={panel} {writing} {paper} link={(view) => link?.open(view)} chooseImage={(take) => images?.open(undefined, take)} />{/if}
        </div>
      </div>
      <textarea class="input" id="text" name="text" rows="20" hidden={writing.mode !== null || writing.busy} aria-invalid={problems.length > 0 ? 'true' : undefined} bind:value={draft.text}></textarea>
      <Problems {problems} goTo={writing.mode ? (problem) => void writing.goTo(problem) : undefined} />
      <Problems hints problems={writing.hints} goTo={(hint) => void writing.goTo(hint)} />
      <p class="help">
        {#if writing.mode !== 'visual'}Pages are written in Markdown.{/if} <a href="/guide" target="_blank">How to write here</a>
        {#if !writing.mode && data.mayUpload}<a href={uploadPath} target="_blank">Add an image</a>{/if}
      </p>
    </div>

    <div class="top">
      <Field label="Tags" name="tags" bind:value={draft.tags} {result} autocomplete="off" help="Separate them with commas." />
      <Field label="What you changed" name="summary" bind:value={draft.summary} {result} maxlength={300} autocomplete="off" help="One line for the history. You can leave it empty." />
    </div>
    {#if data.themes}<ThemeField bind:value={draft.theme} offers={data.themes.themes} usual={data.themes.usual} {result} />
    {:else}<input type="hidden" name="theme" value={draft.theme}>{/if}
    <p class="help">
      {#if terms.url}By saving, you agree that others may use your text under <a href={terms.url} target="_blank" rel="license">{terms.name}</a>.
      {:else}By saving, you let this wiki show your text. Apart from that, you keep all rights to it.{/if}
    </p>
    <div class="actions">
      <button class="button">{waits ? 'Send for approval' : 'Save'}</button>
      <button class="button quiet" formaction="?/preview" formnovalidate>Preview</button>
    </div>
  </form>
  {#if writing.mode || writing.busy}<Images bind:this={images} insert={insertImage} leave={() => writing.focus()} mayUpload={data.mayUpload} action={uploadPath} {existing} {waits} />{/if}
</div>

<form id="settings" onsubmit={(event) => event.preventDefault()}></form>

{#snippet lostMessage()}
  {#if lost}<p class="lost" role="alert" tabindex="-1">{lost} Your text is still here.</p>{/if}
{/snippet}

<style>
  .screen { max-width: calc(76rem + 2 * var(--edge)); }
  .top { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: 20px 32px; }
  .head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: end; gap: 4px 24px; }
  .switch { display: flex; gap: 24px; margin-bottom: 8px; }
  .switch button { padding: 4px 0; border: 0; border-bottom: 4px solid transparent; background: none; cursor: pointer; }
  .switch button:hover { border-color: var(--line); }
  .switch button[aria-pressed='true'] { border-color: var(--ink); font-weight: 650; }
  .note { margin: 0; font-weight: 600; color: var(--red); }
  .note:not(:empty) { margin-bottom: 10px; }
  @media (min-width: 1100px) { .sides { display: grid; grid-template-columns: minmax(0, 1fr) 20rem; gap: 24px; align-items: start; } }
  .text { position: relative; }
  .canvas { margin-top: -2px; container: ws-canvas / inline-size; border: 2px solid var(--ink); }
  .canvas > div { background: var(--ws-paper, var(--paper)); }
  .canvas:focus-within { outline: 3px solid var(--red); outline-offset: 2px; }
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
