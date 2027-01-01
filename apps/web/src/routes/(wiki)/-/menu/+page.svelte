<script lang="ts">
  import { tick, untrack } from 'svelte'
  import type { MenuEntry } from '@wikistead/core'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { canMove, changeLines, groupAbove, type Line, linesOf, readLines } from '#lib/menu-form.ts'
  import { submit } from '#lib/submit.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  type Row = Line & { id: number }
  let made = 0
  const row = (line: Line): Row => ({ id: made++, ...line })

  /** What a form that was sent without scripts came back with. */
  const changed = $derived(form?.done?.lines ? form.done as unknown as { lines: Line[]; focus: number; version: number } : null)
  /** What someone else saved in the meantime. */
  const theirs = $derived(form?.problem?.code === 'settings-changed' ? form.problem.details as unknown as { entries: MenuEntry[]; version: number } : null)
  const version = $derived(theirs?.version ?? changed?.version ?? (form?.values ? Number(form.values.version) : data.menu.version))

  const start = (): Line[] => changed?.lines ?? (form?.values ? readLines((name) => form.values?.[name] ?? '') : linesOf(data.menu.entries))
  let rows = $state(untrack(() => start().map(row)))
  let said = $state('')
  let list: HTMLElement

  /** Shows the menu the way it was stored, with addresses in their final form. */
  const refill = () => { rows = linesOf(data.menu.entries).map(row) }

  async function change(event: MouseEvent, command: string) {
    event.preventDefault()
    const result = changeLines(rows, command, row)
    rows = result.lines
    await tick()
    const line = list.querySelectorAll('fieldset')[result.focus]
    const [what] = command.split('-')
    const again = line?.querySelector<HTMLElement>(`[value^="${what}-"]`)
    const moved = what === 'up' || what === 'down'
    ;(moved ? again ?? line?.querySelector<HTMLElement>('[value^="up-"], [value^="down-"]') : line?.querySelector('input:not([type="hidden"])') as HTMLElement | null)?.focus()
    if (moved) said = `Now line ${result.focus + 1} of ${rows.length}.`
  }
  const problemOf = (field: string) => (form?.problem?.field === field ? form.problem.message : null)
</script>

<svelte:head><title>Menu – {data.wiki?.name}</title></svelte:head>

{#snippet action(command: string, label: string)}
  <button class="button link" name="do" value={command} formnovalidate onclick={(event) => change(event, command)}>{label}</button>
{/snippet}

{#snippet field(name: string, label: string, index: number, value: string, set: (value: string) => void, help?: string)}
  {const problem = $derived(problemOf(`${name}-${index}`))}
  <div>
    <label class="label" for="{name}-{index}">{label}</label>
    <!-- svelte-ignore a11y_autofocus -->
    <input class="input" id="{name}-{index}" name="{name}-{index}" bind:value={() => value, set} maxlength={name === 'label' ? 60 : 500} autocomplete="off" spellcheck={name === 'label'} autocapitalize={name === 'label' ? undefined : 'none'}
      autofocus={name === 'label' && changed?.focus === index} aria-invalid={problem ? 'true' : undefined} aria-describedby={problem ? `wrong-${name}-${index}` : help}>
    {#if problem}<p class="wrong" id="wrong-{name}-{index}">{problem}</p>{/if}
  </div>
{/snippet}

<div class="screen">
  <form class="stack" method="post" {@attach submit({ keep: true, after: (result) => { if (result.type === 'success') void tick().then(() => setTimeout(refill)) } })}>
    <!-- Enter in a field presses the first button of a form. -->
    <button class="hidden" tabindex="-1" aria-hidden="true">Save menu</button>
    <h1>Menu</h1>
    <input type="hidden" name="version" value={version}>
    <input type="hidden" name="lines" value={rows.length}>
    {#if form?.done?.saved}<Notice status><p>Menu saved.</p></Notice>{/if}
    <Problem result={form} fields={rows.flatMap((_, index) => [`label-${index}`, `to-${index}`])} />
    {#if theirs}
      <section aria-labelledby="theirs">
        <h2 id="theirs">Now saved</h2>
        <ul>
          {#each theirs.entries as entry, index (index)}
            <li>{entry.label}{#if 'links' in entry}<ul>{#each entry.links as { label, to }, inner (inner)}<li>{label} <span class="faint">{to}</span></li>{/each}</ul>{:else}{' '}<span class="faint">{entry.to}</span>{/if}</li>
          {:else}<li>An empty menu</li>{/each}
        </ul>
        <p>Your own version is below. Saving again uses yours.</p>
      </section>
    {/if}
    <p id="targets">A link leads to a page of this wiki, such as <code>guide:first-steps</code>, to one of its lists, such as <code>/-/tags/harbour</code>, or to another website with an address that starts with <code>https://</code>.</p>

    <div class="lines" bind:this={list}>
      {#each rows as line, index (line.id)}
        {const into = $derived(groupAbove(rows, index))}
        <fieldset class={{ inside: line.kind === 'inside' }}>
          <legend class="hidden">Line {index + 1}</legend>
          <input type="hidden" name="kind-{index}" value={line.kind}>
          <div class="fields">
            {@render field('label', line.kind === 'group' ? 'Name of the group' : 'Name', index, line.label, (value) => { line.label = value })}
            {#if line.kind !== 'group'}{@render field('to', 'Leads to', index, line.to, (value) => { line.to = value }, 'targets')}{/if}
          </div>
          <div class="actions">
            {#if canMove(rows, index, -1)}{@render action(`up-${index}`, 'Move up')}{/if}
            {#if canMove(rows, index, 1)}{@render action(`down-${index}`, 'Move down')}{/if}
            {#if into}{@render action(`in-${index}`, into.label ? `Put into "${into.label}"` : 'Put into the group above')}{/if}
            {#if line.kind === 'inside'}{@render action(`out-${index}`, 'Take out of the group')}{/if}
            {#if line.kind === 'group'}{@render action(`add-${index}`, 'Add a link to this group')}{/if}
            {@render action(`remove-${index}`, line.kind === 'group' ? 'Remove with its links' : 'Remove')}
          </div>
        </fieldset>
      {:else}<p>The menu is empty and is not shown.</p>{/each}
    </div>
    <p class="hidden" aria-live="polite">{said}</p>
    <div class="actions">
      <button class="button quiet" name="do" value="link" formnovalidate onclick={(event) => change(event, 'link')}>Add a link</button>
      <button class="button quiet" name="do" value="group" formnovalidate onclick={(event) => change(event, 'group')}>Add a group</button>
    </div>
    <div class="actions">
      <button class="button">Save menu</button>
      {#if !data.menu.usual}<button class="button quiet" name="do" value="usual" formnovalidate>Use the usual menu</button>{/if}
    </div>
  </form>
</div>

<style>
  .lines { max-width: 52rem; border-bottom: 1px solid var(--line); }
  fieldset { padding: 16px 0; border-top: 1px solid var(--line); }
  .inside { margin-left: clamp(16px, 5vw, 48px); }
  .fields { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); gap: 12px 20px; }
  fieldset .actions { gap: 6px 20px; margin-top: 10px; }
  @media (max-width: 560px) { .fields { grid-template-columns: minmax(0, 1fr); } }
</style>
