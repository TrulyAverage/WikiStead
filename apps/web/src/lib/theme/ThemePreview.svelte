<script lang="ts">
  import '@wikistead/render/base.css'
  import type { WikiView } from '@wikistead/core'
  import type { Logo } from '@wikistead/theme'
  import WikiLook from '#lib/look/WikiLook.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import PageList from '#lib/page/PageList.svelte'
  import type { ShownPage } from '#lib/server/theme-page.ts'

  /** A page of the wiki with a theme that nobody else sees yet. Nothing in it can be used. */
  interface Props {
    wiki: WikiView
    logo: Logo | null
    shown: ShownPage
    /** The class that the style sheet of the theme applies to. */
    of: string
  }
  let { wiki, logo, shown, of }: Props = $props()

  const entry = (id: string, title: string) => ({ id, title, category: '', name: id })
  const PAGES = [entry('first-steps', 'First steps'), entry('people', 'People and places'), entry('rules', 'What we agreed on'), entry('sources', 'Where the pictures come from')]
</script>

<div class="ws-frame" inert>
  <div class="ws-area {of}">
    <WikiLook {wiki} {logo} still>
      {#snippet sheet()}
        <div class="ws-sheet">
          {#if shown.kind === 'list'}
            <div class="screen stack">
              <h1>Pages</h1>
              <p><span class="button">Write a new page</span> <span class="button quiet">Tags</span></p>
              <PageList pages={PAGES} next={null} empty="" />
            </div>
          {:else}
            <div class="screen"><h1 class="title">{shown.title}</h1><PageBody html={shown.html} css={shown.css} /></div>
          {/if}
        </div>
      {/snippet}
    </WikiLook>
  </div>
</div>

<style>
  /* The same as on the screen for reading. */
  .title { margin-bottom: 24px; padding-bottom: 14px; border-bottom: 1px solid var(--line); }
</style>
