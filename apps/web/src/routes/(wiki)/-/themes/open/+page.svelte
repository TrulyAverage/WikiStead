<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { sizeOf } from '#lib/size.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const problem = $derived(form?.problem?.field === 'file' ? form.problem.message : null)
</script>

<svelte:head><title>Open a theme file – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Open a theme file</h1>
  <p>The theme becomes a draft that only you see. You can look at it and change it before you publish it. Its images are added to this wiki.</p>
  <!-- A plain form, because browsers show by themselves how much of a large file is sent. -->
  <form class="narrow stack" method="post" enctype="multipart/form-data">
    <Problem result={form} fields={['name', 'file']} />
    <Field label="Name" name="name" value={form?.values?.name ?? ''} result={form} maxlength={60} autocomplete="off" help="Leave this empty to keep the name in the file." />
    <div>
      <label class="label" for="file">Theme file</label>
      <input id="file" name="file" type="file" accept=".zip,application/zip" required aria-describedby="file-help{problem ? ' file-wrong' : ''}" aria-invalid={problem ? 'true' : undefined}>
      {#if problem}<p class="wrong" id="file-wrong">{problem}</p>{/if}
      <p class="help" id="file-help">A file ending in .theme.zip, up to {sizeOf(data.most)}.</p>
    </div>
    <button class="button">Open theme</button>
  </form>
</div>

<style>
  input[type='file'] { display: block; max-width: 100%; margin-bottom: 8px; }
</style>
