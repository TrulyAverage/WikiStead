<script lang="ts">
  import { addColumn, addRow, type Align, alignColumn, moveColumn, moveRow, type PlaceInTable, removeColumn, removeRow } from '@wikistead/editor'
  import type { Writing } from './writing.svelte.ts'

  /** Rows and columns of the table with the cursor. */
  let { writing, place }: { writing: Writing; place: PlaceInTable } = $props()

  const id = $props.id()
  type Command = Parameters<NonNullable<Writing['visual']>['run']>[0]
  const run = (command: Command) => void writing.visual!.run(command)
  const ALIGNMENTS: [Align, string][] = [['none', 'Automatic'], ['left', 'Left'], ['center', 'Center'], ['right', 'Right']]
</script>

<div class="part" role="group" aria-labelledby="{id}-row">
  <p class="label" id="{id}-row">Row {place.row + 1} of {place.rows}{place.row === 0 ? ', the header' : ''}</p>
  <div class="tools">
    <button type="button" onclick={() => run(addRow('before'))}>Add row above</button>
    <button type="button" onclick={() => run(addRow('after'))}>Add row below</button>
    <button type="button" disabled={place.row === 0} onclick={() => run(moveRow('up'))}>Move row up</button>
    <button type="button" disabled={place.row === place.rows - 1} onclick={() => run(moveRow('down'))}>Move row down</button>
    <button type="button" onclick={() => run(removeRow)}>Remove row</button>
  </div>
</div>
<div class="part" role="group" aria-labelledby="{id}-column">
  <p class="label" id="{id}-column">Column {place.column + 1} of {place.columns}</p>
  <div class="tools">
    <button type="button" onclick={() => run(addColumn('before'))}>Add column before</button>
    <button type="button" onclick={() => run(addColumn('after'))}>Add column after</button>
    <button type="button" disabled={place.column === 0} onclick={() => run(moveColumn('up'))}>Move column left</button>
    <button type="button" disabled={place.column === place.columns - 1} onclick={() => run(moveColumn('down'))}>Move column right</button>
    <button type="button" onclick={() => run(removeColumn)}>Remove column</button>
  </div>
  <label class="label" for="{id}-align">Alignment of the column</label>
  <select id="{id}-align" form="settings" class="input" value={place.align} onchange={(event) => writing.visual!.runQuietly(alignColumn(event.currentTarget.value as Align))}>
    {#each ALIGNMENTS as [align, name] (align)}<option value={align}>{name}</option>{/each}
  </select>
</div>

<style>
  .part { margin-top: 18px; }
  .tools { display: grid; grid-template-columns: repeat(auto-fill, minmax(8.25rem, 1fr)); gap: 4px 12px; }
  .tools button { padding: 3px 0; font-size: 15px; text-align: left; border: 0; background: none; text-decoration: underline; text-underline-offset: .16em; cursor: pointer; }
  .tools button:disabled { color: var(--faint); text-decoration: none; cursor: default; }
  label { margin-top: 14px; }
</style>
