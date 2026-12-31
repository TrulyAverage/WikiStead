<script lang="ts">
  import Field from '#lib/look/Field.svelte'
  import AccessForm from '#lib/page/AccessForm.svelte'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()
</script>

<svelte:head><title>{data.category ? `Permissions of the category ${data.category}` : 'Permissions of categories'} – {data.wiki?.name}</title></svelte:head>

<div class="screen stack">
  {#if data.category}
    {#key data.category}
      <AccessForm rules={data.rules} before={data.before} result={form} about="Whoever can read a page can also read its whole history.">
        <h1>Permissions of the category {data.category}</h1>
        <p>These rules apply to every page in the category that has no rule of its own. <a href="/-/pages?category={encodeURIComponent(data.category)}">Pages in this category</a></p>
      </AccessForm>
    {/key}
  {:else}
    <h1>Permissions of categories</h1>
    <p>Pages in a category can have other permissions than the rest of the wiki.</p>
    {#if data.asked}<p class="wrong">"{data.asked}" cannot be a category. Use letters, digits and hyphens.</p>{/if}
    {#if data.categories.length > 0}
      <ul>{#each data.categories as name (name)}<li><a href="?category={encodeURIComponent(name)}">{name}</a></li>{/each}</ul>
    {/if}
    <form class="narrow stack">
      <Field label="Category" name="category" required maxlength={50} autocomplete="off" help="It does not need to have pages yet." />
      <button class="button">Continue</button>
    </form>
  {/if}
</div>
