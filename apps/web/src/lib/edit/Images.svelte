<script lang="ts">
  import type { FileView } from '@wikistead/core'
  import { deserialize } from '$app/forms'
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { DESCRIPTION_HELP, IMAGE_TYPES } from './images.ts'

  /** Chooses an image of the wiki, or adds one, and puts it into the text. */
  interface Props {
    /** Takes the image. `quiet` leaves the cursor where it is, because the person went on writing meanwhile. */
    insert(image: Pick<FileView, 'name' | 'description'>, quiet: boolean): void
    /** Goes back to writing. */
    leave(): void
    mayUpload: boolean
    action: string
    existing: boolean
    /** Whether images wait for a moderator. */
    waits: boolean
  }
  let { insert: take, leave, mayUpload, action, existing, waits }: Props = $props()

  interface Listed { files: FileView[]; next: string | null; limit: number }
  let dialog: HTMLDialogElement
  let listed: Listed | null = $state(null)
  let failed = $state(false)

  let file: File | null = $state.raw(null)
  let given = $state(false)
  let name = $state('')
  let description = $state('')
  let replace = $state(false)
  let result: FormResult | null = $state(null)
  let sending: { name: string; part: number; request: XMLHttpRequest } | null = $state.raw(null)

  type Chosen = Pick<FileView, 'name' | 'description'>
  /** Where the image goes if it does not go into the text, such as a setting. */
  let instead: ((image: Chosen) => void) | null = $state.raw(null)

  export function open(dropped?: File, use?: (image: Chosen) => void): void {
    if (sending) return
    instead = use ?? null
    result = null
    replace = false
    file = dropped ?? null
    given = dropped !== undefined
    // Browsers call every image from the clipboard the same.
    name = dropped && !/^image\.\w+$/i.test(dropped.name) ? dropped.name : ''
    description = ''
    listed = null
    dialog.showModal()
    void load()
  }

  async function load(after?: string): Promise<void> {
    failed = false
    try {
      const response = await fetch(`/-/files/list${after ? `?after=${encodeURIComponent(after)}` : ''}`)
      if (!response.ok) throw new Error()
      const part = await response.json() as Listed
      listed = { ...part, files: [...(after ? listed?.files ?? [] : []), ...part.files] }
    } catch {
      failed = true
    }
  }

  function insert(image: Chosen, quiet = false): void {
    dialog.close()
    if (instead) instead(image)
    else take(image, quiet)
  }

  const refuse = (message: string, field?: string) => {
    result = { action: 'default', problem: { code: 'invalid', message, ...(field ? { field } : {}), details: {} } }
    if (!dialog.open) dialog.showModal()
  }

  /** The request that sends the file is an old kind, because the newer one does not tell how far it is. */
  function send(event: SubmitEvent): void {
    event.preventDefault()
    if (!file) return refuse('Choose a file.', 'file')
    if (listed && file.size > listed.limit) return refuse(`This file is too large. The limit is ${Math.floor(listed.limit / 1_000_000)} MB.`, 'file')
    const data = new FormData()
    data.set('file', file)
    data.set('name', name)
    data.set('description', description)
    data.set('stay', 'on')
    if (replace) data.set('replace', 'on')
    const request = new XMLHttpRequest()
    const shown = name || file.name
    sending = { name: shown, part: 0, request }
    request.upload.onprogress = ({ loaded, total }) => { sending = { name: shown, part: loaded / total, request } }
    request.onloadend = () => {
      sending = null
      if (request.status === 0) {
        if (!stopped) refuse('The website cannot be reached. Check your connection, then try again.')
        stopped = false
        return
      }
      try {
        const answer = deserialize(request.responseText)
        if (answer.type === 'success') insert((answer.data as { done: { file: FileView } }).done.file, true)
        else if (answer.type === 'failure') {
          result = answer.data as unknown as FormResult
          dialog.showModal()
        } else refuse('Something went wrong on our side.')
      } catch {
        refuse('Something went wrong on our side.')
      }
    }
    request.open('POST', action)
    request.setRequestHeader('accept', 'application/json')
    request.setRequestHeader('x-sveltekit-action', 'true')
    request.send(data)
    dialog.close()
    if (!instead) leave()
  }
  let stopped = false

  const mayReplace = $derived.by(() => result?.problem?.code === 'file-exists' && result.problem.details.mayReplace === true)
</script>

{#if sending}
  <div class="sending">
    <label>Sending {sending.name} <progress max="1" value={sending.part} aria-label="Sending {sending.name}"></progress></label>
    <button type="button" class="button link" onclick={() => { stopped = true; sending?.request.abort() }}>Stop</button>
  </div>
{/if}

<dialog bind:this={dialog} aria-labelledby="image-title">
  <header>
    <h2 id="image-title">Image</h2>
    <button type="button" class="button quiet" onclick={() => dialog.close()}>Close</button>
  </header>
  <div class="body">
    {#if mayUpload}
      <form class="stack" onsubmit={send} novalidate>
        <h3>Add an image</h3>
        <Problem {result} fields={['file', 'name', 'description']} />
        <div>
          {#if given && file}
            <p><strong>File:</strong> {file.name}</p>
          {:else}
            <label class="label" for="image-file">File</label>
            <input class="input" id="image-file" type="file" accept={IMAGE_TYPES} aria-invalid={result?.problem?.field === 'file' ? 'true' : undefined}
              onchange={(event) => { file = event.currentTarget.files?.[0] ?? null; name = file?.name ?? '' }}>
          {/if}
          {#if result?.problem?.field === 'file'}<p class="wrong">{result.problem.message}</p>{/if}
        </div>
        <Field label="Name" name="name" bind:value={name} {result} maxlength={200} autocomplete="off" />
        {#if mayReplace}<label class="check"><input type="checkbox" bind:checked={replace}> Replace the image with this name</label>{/if}
        <Field label="Description" name="description" bind:value={description} {result} maxlength={500} autocomplete="off" help={DESCRIPTION_HELP} />
        {#if waits}<p class="help">A moderator checks the image before others see it.</p>
        {:else if !existing}<p class="help">Until this page is saved, everyone who can read the wiki can see its images.</p>{/if}
        <button class="button">Add image</button>
      </form>
    {/if}
    <section>
      <h3>Images of this wiki</h3>
      {#if failed}<p class="wrong">The list could not be loaded. <button type="button" class="button link" onclick={() => load()}>Try again</button></p>
      {:else if !listed}<p>Loading…</p>
      {:else if listed.files.length === 0}<p>There are no images yet.</p>
      {:else}
        <ul>
          {#each listed.files as image (image.id)}
            <li><button type="button" aria-label="{instead ? 'Choose' : 'Insert'} {image.name}" onclick={() => insert(image)}>
              <img src={image.pageUrl} alt="" width={image.width} height={image.height} loading="lazy"><span>{image.name}</span>
            </button></li>
          {/each}
        </ul>
        {#if listed.next}<button type="button" class="button quiet" onclick={() => load(listed!.next!)}>More images</button>{/if}
      {/if}
    </section>
  </div>
</dialog>

<style>
  .sending { position: fixed; right: var(--edge); bottom: 24px; z-index: 6; display: flex; gap: 20px; align-items: center; max-width: calc(100vw - 2 * var(--edge)); padding: 12px 18px; background: var(--yellow); overflow-wrap: anywhere; }
  progress { width: 9rem; accent-color: var(--ink); vertical-align: middle; }
  dialog { width: min(62rem, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 0; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); }
  dialog::backdrop { background: rgb(23 52 59 / 55%); }
  header { display: flex; justify-content: space-between; align-items: center; padding: 16px 24px; border-bottom: 1px solid var(--line); }
  .body { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: 32px 40px; padding: 24px; }
  ul { display: grid; grid-template-columns: repeat(auto-fill, minmax(8rem, 1fr)); gap: 14px; margin: 14px 0; padding: 0; list-style: none; }
  li { min-width: 0; }
  li button { display: block; width: 100%; padding: 0; border: 0; background: none; text-align: left; cursor: pointer; overflow-wrap: anywhere; font-size: 15px; }
  li button:hover span { text-decoration: underline; }
  img { display: block; width: 100%; height: 6.5rem; object-fit: contain; background: var(--soft); }
</style>
