<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
</script>

<svelte:head><title>Rename {data.label} – {data.wiki?.name}</title></svelte:head>

<form class="screen narrow stack" method="post" {@attach submit({ keep: true })}>
  <h1>Rename {data.label} in code</h1>
  <p>Pages that use <code>:::{data.name}</code> go on working. The name that people see is on the <a href="/-/elements/{data.name}">screen of the element</a>.</p>
  <Problem result={form} fields={['name']} />
  <Field label="Name in code" name="name" value={form?.values?.name ?? data.name} result={form} required maxlength={40} autocomplete="off" autocapitalize="none" spellcheck="false" help="Small letters, digits and hyphens, such as character-card." />
  <div class="actions"><button class="button">Rename</button><a class="button quiet" href="/-/elements/{data.name}">Cancel</a></div>
</form>
