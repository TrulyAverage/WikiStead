<script lang="ts">
  import Problem from '#lib/look/Problem.svelte'
  import BlockFields from '#lib/moderate/BlockFields.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const { person, accountId, block } = $derived(data.profile)
  const result = $derived(form as FormResult | null)
</script>

<svelte:head><title>Block {person.name}</title></svelte:head>

<div class="screen">
  <form class="narrow stack" method="post" action="?/block" {@attach submit({ keep: true })}>
    <h1>{block ? `Change the block of ${person.name}` : `Block ${person.name}`}</h1>
    <p>They can still read what everyone can read, but they cannot change anything or join again. They keep their role for the time after the block.</p>
    <Problem {result} fields={['reason', 'until']} />
    <input type="hidden" name="accountId" value={accountId}>
    <BlockFields {result} />
    <div class="actions">
      <button class="button">{block ? 'Change block' : 'Block'}</button>
      <a class="button quiet" href="/-/person/{encodeURIComponent(person.username)}">Cancel</a>
    </div>
  </form>
</div>
