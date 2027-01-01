<script lang="ts">
  import { entryId, openInsertMenu } from '@wikistead/editor/visual'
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

<svelte:window onresize={() => { scrolled++ }} />

<span bind:this={anchor} hidden></span>
{#if empty}
  <button type="button" class="plus" aria-label="Add something here" style:left="{empty.left}px" style:top="{empty.top}px"
    onmousedown={(event) => event.preventDefault()} onclick={() => writing.visual!.run(openInsertMenu)}></button>
{/if}
{#if menu && place}
  <!-- The text keeps the focus and moves through the list with its own keys. -->
  <ul id="insert-menu" role="listbox" aria-label="Add" class={{ above: place.above }} style:left="{place.left}px" style:top="{place.top}px">
    {#each menu.entries as { name }, index (name)}
      <li id={entryId(index)} role="option" aria-selected={index === menu.active} {@attach index === menu.active && follow}
        onmousedown={(event) => { event.preventDefault(); menu.choose(index) }}>{name}</li>
    {/each}
  </ul>
{/if}

<style>
  .plus { position: absolute; z-index: 3; width: 34px; height: 34px; padding: 0; border: 2px solid var(--ink); background: var(--paper); cursor: pointer; }
  .plus::before, .plus::after { content: ''; position: absolute; inset: 14px 7px; background: var(--ink); }
  .plus::after { transform: rotate(90deg); }
  .plus:hover { background: var(--soft); }
  ul { position: absolute; z-index: 5; width: 240px; max-height: 276px; overflow-y: auto; margin: 0; padding: 6px 0; border: 2px solid var(--ink); background: var(--paper); list-style: none; }
  .above { transform: translateY(-100%); }
  li { padding: 7px 16px; cursor: pointer; }
  li:hover { background: var(--soft); }
  li[aria-selected='true'] { background: var(--ink); color: var(--paper); }
</style>
