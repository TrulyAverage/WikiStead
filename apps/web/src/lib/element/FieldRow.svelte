<script lang="ts">
  import type { ElementProblem } from '@wikistead/core'
  import type { Field, FieldKind } from '@wikistead/document'
  import { untrack } from 'svelte'
  import { KINDS, nameFor, optionsIn } from './form.ts'
  import Value from './Value.svelte'

  /** One field of an element. Everything in it is part of the form around it, also while it is closed. */
  interface Props {
    field: Field
    index: number
    count: number
    others: Field[]
    problems: ElementProblem[]
    live: boolean
    open: boolean
    change(field: Field): void
    /** With scripts: moves or removes the field. */
    act(what: string): void
    /** With scripts: puts the field into the code. */
    insert(): void
  }
  let { field, index, count, others, problems, live, open = $bindable(), change, act, insert }: Props = $props()

  const wrong = (part: string) => problems.find(({ of }) => of === part)?.message ?? null
  const described = (part: string, help = false) => [wrong(part) && `field-${index}-${part}-wrong`, help && `field-${index}-${part}-help`].filter(Boolean).join(' ') || undefined
  const title = $derived(field.label.trim() || 'New field')
  /** Until someone writes a name for code, it follows the other one. */
  let follows = $state(untrack(() => field.name === ''))
  const set = (part: Partial<Field>) => change({ ...field, ...part })
  const setKind = (kind: FieldKind) => {
    const { options, ...rest } = field
    set({ ...rest, kind, start: '', ...(kind === 'choice' && { options: options ?? [] }) })
  }
  const use = (event: MouseEvent, what: string) => {
    if (!live) return
    event.preventDefault()
    act(what)
  }
</script>

{#snippet note(part: string, help = '')}
  {#if wrong(part)}<p class="wrong" id="field-{index}-{part}-wrong">{wrong(part)}</p>{/if}
  {#if help}<p class="help" id="field-{index}-{part}-help">{help}</p>{/if}
{/snippet}

<li id="field-{index}">
  <details bind:open>
    <summary><strong>{title}</strong> <span class="faint">{KINDS[field.kind]}{field.required ? ', must be filled in' : ''}</span>{#if problems.length > 0}{' '}<span class="wrong">has a mistake</span>{/if}</summary>
    <div class="parts">
      <input type="hidden" name="f{index}.was" value={field.kind}>
      <div>
        <label class="label" for="field-{index}-label">Name</label>
        <input class="input" id="field-{index}-label" name="f{index}.label" value={field.label} maxlength={60} autocomplete="off" aria-invalid={wrong('label') ? 'true' : undefined} aria-describedby={described('label')}
          oninput={(event) => { const label = event.currentTarget.value; set({ label, ...(follows && { name: nameFor(label, others) }) }) }}>
        {@render note('label')}
      </div>
      <div>
        <label class="label" for="field-{index}-name">Name in code</label>
        <input class="input" id="field-{index}-name" name="f{index}.name" value={field.name} maxlength={40} autocomplete="off" autocapitalize="none" spellcheck="false" aria-invalid={wrong('name') ? 'true' : undefined} aria-describedby={described('name', true)}
          oninput={(event) => { follows = event.currentTarget.value === ''; set({ name: event.currentTarget.value }) }}>
        {@render note('name', field.name ? `The code below shows the field with [${field.name}]. If you change this, pages no longer show what people filled in under the old name.` : 'Leave it empty to make one from the name.')}
      </div>
      <div>
        <label class="label" for="field-{index}-kind">What people fill in</label>
        <select class="select" id="field-{index}-kind" name="f{index}.kind" value={field.kind} onchange={(event) => setKind(event.currentTarget.value as FieldKind)}>
          {#each Object.entries(KINDS) as [kind, name] (kind)}<option value={kind} selected={kind === field.kind}>{name}</option>{/each}
        </select>
      </div>
      {#if field.kind === 'choice' || !live}
        <div>
          <label class="label" for="field-{index}-options">What they can choose</label>
          <textarea class="input" id="field-{index}-options" name="f{index}.options" rows="4" aria-invalid={wrong('options') ? 'true' : undefined} aria-describedby={described('options', true)}
            value={(field.options ?? []).join('\n')} onchange={(event) => set({ options: optionsIn(event.currentTarget.value) })}></textarea>
          {@render note('options', live ? 'One on each line' : 'One on each line. Only a choice uses this.')}
        </div>
      {/if}
      <div>
        <Value {field} label="Start value" name="f{index}.start" value={field.start} wrong={wrong('start') !== null} describedBy={described('start', true)} change={(start) => set({ start })} />
        {@render note('start', 'Counts until someone fills in something else. You can leave it empty.')}
      </div>
      <div>
        <label class="label" for="field-{index}-help">Help text</label>
        <input class="input" id="field-{index}-help" name="f{index}.help" value={field.help} maxlength={300} autocomplete="off" aria-invalid={wrong('help') ? 'true' : undefined} aria-describedby={described('help', true)} oninput={(event) => set({ help: event.currentTarget.value })}>
        {@render note('help', 'Stands below the field in the editor.')}
      </div>
      <label class="check"><input type="checkbox" name="f{index}.required" checked={field.required} onchange={(event) => set({ required: event.currentTarget.checked })}> Must be filled in</label>
      {#if live && field.name}<p><button type="button" class="button quiet" onclick={insert}>Put [{field.name}] into the code</button></p>{/if}
    </div>
  </details>
  <div class="moves">
    {#if index > 0}<button class="button link" name="do" value="up:{index}" data-act="up" onclick={(event) => use(event, 'up')}>Up{' '}<span class="hidden">({title})</span></button>{/if}
    {#if index < count - 1}<button class="button link" name="do" value="down:{index}" data-act="down" onclick={(event) => use(event, 'down')}>Down{' '}<span class="hidden">({title})</span></button>{/if}
    <button class="button link" name="do" value="remove:{index}" onclick={(event) => use(event, 'remove')}>Remove{' '}<span class="hidden">({title})</span></button>
  </div>
</li>

<style>
  li { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 4px 16px; align-items: start; padding: 10px 0; border-top: 1px solid var(--line); scroll-margin-top: 16px; }
  details[open] { grid-column: 1 / -1; }
  summary { width: fit-content; max-width: 100%; padding: 4px 0; cursor: pointer; overflow-wrap: anywhere; }
  summary .wrong { font-weight: 400; }
  .parts { display: grid; gap: 18px; max-width: 30rem; padding: 14px 0 10px 18px; }
  .parts .input, .parts .select { width: 100%; }
  .parts p { margin: 5px 0 0; }
  .moves { display: flex; flex-wrap: wrap; gap: 4px 16px; padding: 4px 0; }
  .moves .button { min-height: 28px; }
</style>
