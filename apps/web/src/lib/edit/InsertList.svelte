<script lang="ts">
  import { type Entry, entryId, openInsertMenu } from '@wikistead/editor/visual'
  import type { Writing } from './writing.svelte.ts'

  /** The list of elements that `/` opens in the text, and the button that opens it beside an empty paragraph. */
  let { writing }: { writing: Writing } = $props()

  const HEIGHT = 288
  const WIDTH = 240
  let anchor: HTMLElement | null = $state.raw(null)
  let scrolled = $state(0)

  /** Where a point of the window is for something placed inside the parent. */
  const inside = (left: number, top: number) => {
    const { left: x, top: y } = anchor!.parentElement!.getBoundingClientRect()
    return { left: left - x, top: top - y }
  }

  const menu = $derived(writing.menu)
  const place = $derived.by(() => {
    if (!menu || !anchor) return null
    const { left, top, bottom } = menu.place
    const above = bottom + HEIGHT > window.innerHeight && top > HEIGHT
    const point = inside(Math.max(8, Math.min(left, window.innerWidth - WIDTH - 12)), above ? top - 6 : bottom + 6)
    return { ...point, above }
  })

  /** The empty paragraph with the cursor. */
  const empty = $derived.by(() => {
    if (!anchor || menu || writing.chosen || writing.version < 0 || scrolled < 0) return null
    const { view } = writing.visual!
    const { empty, ['$from']: cursor } = view.state.selection
    if (!empty || cursor.parent.type.name !== 'paragraph' || cursor.parent.content.size > 0) return null
    const dom = view.nodeDOM(cursor.before())
    if (!(dom instanceof HTMLElement)) return null
    const { right, top, height } = dom.getBoundingClientRect()
    return inside(right - 34, top + height / 2 - 17)
  })

  function follow(element: HTMLElement) {
    element.scrollIntoView({ block: 'nearest' })
  }
</script>

{#snippet option({ name, about }: Entry, index: number)}
  <div id={entryId(index)} role="option" tabindex="-1" aria-selected={index === menu!.active} {@attach index === menu!.active && follow}
    onmousedown={(event) => { event.preventDefault(); menu!.choose(index) }}>{name}{#if about}{' '}<span>{about}</span>{/if}</div>
{/snippet}

<svelte:window onresize={() => { scrolled++ }} />

<span bind:this={anchor} hidden></span>
{#if empty}
  <button type="button" class="plus" aria-label="Add something here" style:left="{empty.left}px" style:top="{empty.top}px"
    onmousedown={(event) => event.preventDefault()} onclick={() => writing.visual!.run(openInsertMenu)}></button>
{/if}
{#if menu && place}
  <!-- The text keeps the focus and moves through the list with its own keys. -->
  <div id="insert-menu" role="listbox" aria-label="Add" class={{ above: place.above }} style:left="{place.left}px" style:top="{place.top}px">
    {#each menu.entries as entry, index (index)}{#if !entry.own}{@render option(entry, index)}{/if}{/each}
    {#if menu.entries.some(({ own }) => own)}
      <div class="group" role="group" aria-labelledby="insert-own">
        <p id="insert-own" aria-hidden="true">This wiki</p>
        {#each menu.entries as entry, index (index)}{#if entry.own}{@render option(entry, index)}{/if}{/each}
      </div>
    {/if}
  </div>
{/if}

<style>
  .plus { position: absolute; z-index: 3; width: 34px; height: 34px; padding: 0; border: 2px solid var(--ink); background: var(--paper); cursor: pointer; }
  .plus::before, .plus::after { content: ''; position: absolute; inset: 14px 7px; background: var(--ink); }
  .plus::after { transform: rotate(90deg); }
  .plus:hover { background: var(--soft); }
  /* Above the toolbar, which stays at the top. */
  #insert-menu { position: absolute; z-index: 7; width: 240px; max-height: 276px; overflow-y: auto; margin: 0; padding: 6px 0; border: 2px solid var(--ink); background: var(--paper); }
  .above { transform: translateY(-100%); }
  .group { margin-top: 6px; padding-top: 8px; border-top: 1px solid var(--line); }
  .group p { padding: 0 16px 2px; font-size: 15px; font-weight: 650; }
  [role='option'] { padding: 7px 16px; cursor: pointer; }
  [role='option'] span { display: block; font-size: 15px; }
  [role='option']:not([aria-selected='true']) span { color: var(--faint); }
  [role='option']:hover { background: var(--soft); }
  [role='option'][aria-selected='true'] { background: var(--ink); color: var(--paper); }
</style>
