<script lang="ts">
  import { DESCRIPTION_HELP, IMAGE_TYPES } from '#lib/edit/images.ts'
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { pagePath } from '#lib/page-path.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const wrong = $derived(form?.problem?.field === 'file' ? form.problem.message : null)
</script>

<svelte:head><title>Add an image{data.wiki ? ` – ${data.wiki.name}` : ''}</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" enctype="multipart/form-data" {@attach submit({ keep: true })}>
    <h1>Add an image</h1>
    {#if data.page}<p>For the page <a href={pagePath(data.page)}>{data.page.title}</a>. Whoever can read that page can see the image.</p>{/if}
    <Problem result={form} fields={['file', 'name', 'description']} />
    <div>
      <label class="label" for="file">File</label>
      <input class="input" id="file" name="file" type="file" accept={IMAGE_TYPES} required aria-describedby="about-file" aria-invalid={wrong ? 'true' : undefined}>
      {#if wrong}<p class="wrong">{wrong}</p>{/if}
      <p class="help" id="about-file">PNG, JPEG, GIF, WebP or AVIF, up to {Math.floor(data.limit / 1_000_000)} MB. Details such as the place where a photo was taken are removed.</p>
    </div>
    <Field label="Name" name="name" value={form?.values?.name ?? ''} result={form} maxlength={200} autocomplete="off" help="Pages use it to show the image. Leave it empty to keep the name of the file." />
    {#if form?.problem?.code === 'file-exists' && form.problem.details.mayReplace}
      <label class="check"><input type="checkbox" name="replace"> Replace the image with this name</label>
    {/if}
    <Field label="Description" name="description" value={form?.values?.description ?? ''} result={form} maxlength={500} autocomplete="off" help={DESCRIPTION_HELP} />
    <button class="button">Add image</button>
  </form>
</div>
