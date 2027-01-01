<script lang="ts">
  /** Names of parts of a screen, of which one is shown. Each part is a `tabpanel` with the id `part-…`. */
  interface Props {
    label: string
    tabs: { name: string; label: string; mistake?: boolean }[]
    selected: string
  }
  let { label, tabs, selected = $bindable() }: Props = $props()

  function move(event: KeyboardEvent): void {
    const at = tabs.findIndex(({ name }) => name === selected)
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    selected = tabs.at(next % tabs.length)!.name
    document.getElementById(`tab-${selected}`)?.focus()
  }
</script>

<div class="tabs" role="tablist" aria-label={label} tabindex="-1" onkeydown={move}>
  {#each tabs as { name, label, mistake } (name)}
    <button type="button" role="tab" id="tab-{name}" aria-selected={selected === name} aria-controls="part-{name}" tabindex={selected === name ? 0 : -1} onclick={() => { selected = name }}>{label}{#if mistake}{' '}<span class="mistake">(mistake)</span>{/if}</button>
  {/each}
</div>

<style>
  .tabs { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-bottom: 24px; border-bottom: 1px solid var(--line); }
  button { padding: 4px 0; border: 0; border-bottom: 4px solid transparent; background: none; cursor: pointer; }
  button:hover { border-color: var(--line); }
  [aria-selected='true'] { border-color: var(--ink); font-weight: 650; }
  .mistake { color: var(--red); }
</style>
