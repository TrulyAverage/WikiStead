<script lang="ts">
  import Day from '#lib/look/Day.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import CssOff from '#lib/theme/CssOff.svelte'
  import { onPages } from '#lib/element/words.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const here = $derived(data.elements.filter(({ deleted }) => !deleted))
  const gone = $derived(data.elements.filter(({ deleted }) => deleted))
  const people = (names: string[]) => new Intl.ListFormat('en-GB').format(names.map((name) => (name === data.person?.username ? 'you' : name)))
</script>

<svelte:head><title>Elements – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  <h1>Elements</h1>
  <p>An element is a part of a page that you design once. People add it to their pages and fill in its fields, such as the name and portrait on a character card. When you change the element, every page with it changes too.</p>
  {#if result?.done?.text}<Notice status><p>{result.done.text}</p></Notice>{/if}
  <Problem {result} />
  <CssOff off={data.cssOff} />
  <p><a class="button" href="/-/elements/new">Make an element</a></p>

  {#if here.length > 0}
    <ul aria-label="Elements of this wiki">
      {#each here as { name, label, about, pages, drafts } (name)}
        <li>
          <h2><a href="/-/elements/{name}">{label}</a></h2>
          {#if about}<p>{about}</p>{/if}
          <p class="more"><code>:::{name}</code><span>{onPages(pages)}</span>{#if drafts.length > 0}<span>Draft by {people(drafts)}</span>{/if}</p>
        </li>
      {/each}
    </ul>
  {:else}<p>This wiki has no elements of its own yet.</p>{/if}

  {#if gone.length > 0}
    <h2>Deleted elements</h2>
    <p>Pages with them still have what people filled in, and show it in a plain box.</p>
    <ul aria-label="Deleted elements">
      {#each gone as { name, label, pages, deleted } (name)}
        <li class="gone">
          <div>
            <h3>{label}</h3>
            <p class="more"><span>{onPages(pages)}</span><span>Can be brought back until <Day date={deleted!.until} /></span></p>
          </div>
          <form method="post" action="?/restore" {@attach submit()}>
            <input type="hidden" name="name" value={name}>
            <button class="button quiet">Bring back{' '}<span class="hidden">{label}</span></button>
          </form>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  ul { padding: 0; list-style: none; }
  li { padding: 16px 0; border-top: 1px solid var(--line); overflow-wrap: anywhere; }
  li h2, li h3 { margin: 0 0 2px; font-size: 1.25rem; }
  li p { margin: 0; }
  .more { display: flex; flex-wrap: wrap; gap: 2px 18px; margin-top: 4px; font-size: 16px; }
  .gone { display: flex; flex-wrap: wrap; gap: 10px 20px; align-items: center; justify-content: space-between; }
</style>
