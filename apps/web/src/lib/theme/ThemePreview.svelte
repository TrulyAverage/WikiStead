<script lang="ts">
  import '@wikistead/render/base.css'
  import type { WikiView } from '@wikistead/core'
  import type { Logo } from '@wikistead/theme'
  import WikiLook from '#lib/look/WikiLook.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import PageList from '#lib/page/PageList.svelte'
  import type { ShownPage } from '#lib/server/theme-page.ts'
  import { partAt } from './parts.ts'
  import { PART_NAMES } from './values.ts'

  /** A page of the wiki with a theme that nobody else sees yet. Nothing in it can be used. */
  interface Props {
    wiki: WikiView
    logo: Logo | null
    shown: ShownPage
    /** The class that the style sheet of the theme applies to. */
    of: string
    /** Takes the setting of the part that someone clicked. */
    choose?(setting: string): void
  }
  let { wiki, logo, shown, of, choose }: Props = $props()

  let area: HTMLElement
  let pointed: ReturnType<typeof partAt> = $state.raw(null)
  const point = ({ clientX, clientY }: MouseEvent) => partAt(area, clientX, clientY)

  /** Shows which part is under the pointer. The frame belongs to the page, so it moves with it. */
  const around = $derived.by(() => {
    if (!pointed) return null
    const { left, top } = area.getBoundingClientRect()
    const { rect } = pointed
    return { left: rect.left - left, top: rect.top - top, width: rect.right - rect.left, height: rect.bottom - rect.top }
  })

  const entry = (id: string, title: string) => ({ id, title, category: '', name: id })
  const PAGES = [entry('first-steps', 'First steps'), entry('people', 'People and places'), entry('rules', 'What we agreed on'), entry('sources', 'Where the pictures come from')]
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions (the tabs above the settings do the same) -->
<div class={['place', choose && 'choosing']} onclick={choose && ((event) => { const part = point(event); if (part) choose(part.setting) })}
  onpointermove={choose && ((event) => { pointed = event.pointerType === 'mouse' ? point(event) : null })} onpointerleave={() => { pointed = null }}>
<div class="ws-frame {of}" inert>
  <div class="ws-area {of}" bind:this={area}>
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
            <div class="screen"><h1 class="title">{shown.title}</h1><PageBody html={shown.html} css={shown.css} sheets={shown.sheets} /></div>
          {/if}
        </div>
      {/snippet}
    </WikiLook>
  </div>
</div>
{#if around && pointed}
  <div class="around" aria-hidden="true" style:left="{around.left}px" style:top="{around.top}px" style:width="{around.width}px" style:height="{around.height}px"><span>{PART_NAMES[pointed.part]}</span></div>
{/if}
</div>

<style>
  .place { position: relative; overflow: hidden; }
  .choosing { cursor: pointer; }
  .around { position: absolute; z-index: 1; outline: 3px solid var(--red); outline-offset: -3px; pointer-events: none; }
  .around span { position: absolute; top: 0; right: 0; padding: 1px 8px; background: var(--red); color: #fff; font-size: 14px; }
  /* The same as on the screen for reading. */
  .title { margin-bottom: 24px; padding-bottom: 14px; border-bottom: 1px solid var(--line); }
</style>
