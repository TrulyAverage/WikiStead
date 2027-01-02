<script lang="ts">
  import { type Field, PALETTE } from '@wikistead/document'
  import { type ElementContent, MOST_FIELDS } from '@wikistead/elements'
  import { onMount, tick, untrack } from 'svelte'
  import { beforeNavigate, goto } from '$app/navigation'
  import CodeField from '#lib/edit/CodeField.svelte'
  import PreviewFrame from '#lib/edit/PreviewFrame.svelte'
  import Problems from '#lib/edit/Problems.svelte'
  import SaveState from '#lib/edit/SaveState.svelte'
  import CodeHelp from '#lib/element/CodeHelp.svelte'
  import FieldRow from '#lib/element/FieldRow.svelte'
  import { changeFields, PARTS, queryOf, readElement, readTried, sampleOf } from '#lib/element/form.ts'
  import Value from '#lib/element/Value.svelte'
  import { onPages } from '#lib/element/words.ts'
  import Canvas from '#lib/look/Canvas.svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import PageBody from '#lib/page/PageBody.svelte'
  import type { FormResult } from '#lib/server/forms.ts'
  import CssNames from '#lib/theme/CssNames.svelte'
  import CssOff from '#lib/theme/CssOff.svelte'
  import { Saving } from '#lib/theme/saving.svelte.ts'
  import type { PageProps } from './$types'

  let { data, form }: PageProps = $props()

  const result = $derived(form as FormResult | null)
  const { element, draft } = $derived(data)
  const address = $derived(`/-/elements/${element.name}`)

  /** A form that came back holds more than the draft. */
  function start() {
    const sent = result?.problem && result.values?.base ? result.values : null
    const content: ElementContent = sent ? readElement((name) => sent[name] ?? '') : draft ?? element
    return { content, tried: sent ? readTried(content.fields, (name) => sent[`v.${name}`]) : data.tried, sent: sent !== null }
  }
  const first = untrack(start)
  let key = 0
  const keyed = (field: Field) => ({ key: key++, field, open: false })
  let label = $state(first.content.label)
  let about = $state(first.content.about)
  let rows = $state.raw(first.content.fields.map(keyed))
  let code = $state(first.content.code)
  let css = $state(first.content.css)
  let tried: Record<string, string> = $state(first.tried)
  const fields = $derived(rows.map(({ field }) => field))
  const content = (): ElementContent => ({ label, about, fields, code, css })
  untrack(() => { const row = rows[data.open ?? -1]; if (row) row.open = true })

  let problems = $state.raw(untrack(() => data.problems))
  let hints = $state.raw(untrack(() => data.hints))
  let view = $state.raw(untrack(() => data.view))
  /** Whether the preview shows something older, because what is there now has a mistake. */
  let old = $state(false)
  const of = (part: string) => problems.filter((problem) => problem.part === part)
  const base = $derived(draft?.base ?? element.versionId)
  const saved = $derived(result?.problem?.code === 'draft-changed' ? Number(result.problem.details.saved) : draft?.saved ?? 0)

  /** Whether scripts run. From then on the preview follows every change, and the draft saves itself. */
  let live = $state(false)
  const own = untrack(() => base)
  const saving = untrack(() => new Saving<ElementContent & { base: string }, object>(`${address}/draft`, saved, () => ({ ...content(), base: own }), () => {}))
  onMount(() => {
    live = true
    const [, part, at] = /^#(field|code|css)-(\d+)$/.exec(location.hash) ?? []
    if (part) void goTo(problems.find((problem) => problem.part === (part === 'field' ? 'fields' : part) && (problem.line ?? problem.field) === Number(at)) ?? { part: part === 'field' ? 'fields' : part, ...(part === 'field' ? { field: Number(at) } : { line: Number(at) }) })
    if (first.sent) changed()
    const retry = () => { if (saving.state === 'failed') void saving.flush() }
    window.addEventListener('online', retry)
    return () => { window.removeEventListener('online', retry); clearTimeout(timer); saving.stop() }
  })

  let timer: ReturnType<typeof setTimeout> | undefined
  let asked = 0
  let trying: Promise<void> | null = null
  function look(pause = 500): void {
    clearTimeout(timer)
    timer = setTimeout(() => { trying = ask() }, pause)
  }
  /** Looks for mistakes, and shows the element with them gone. */
  async function ask(): Promise<void> {
    timer = undefined
    const number = ++asked
    try {
      const response = await fetch(`${address}/try`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content: content(), tried }) })
      if (!response.ok || number !== asked) return
      const answer = await response.json() as Pick<typeof data, 'problems' | 'hints' | 'view'>
      if (number !== asked) return
      problems = answer.problems
      hints = answer.hints
      old = answer.view === null
      if (answer.view) view = answer.view
    } catch {
      // The draft says when the website cannot be reached.
    }
  }
  function changed(): void {
    look()
    saving.touch()
  }

  let codeField: ReturnType<typeof CodeField>
  let cssField: ReturnType<typeof CodeField>
  let said = $state('')
  function setField(index: number, field: Field): void {
    const before = rows[index]!.field
    // A sample that nobody touched follows the field.
    if (tried[before.name] === undefined || tried[before.name] === sampleOf(before) || before.kind !== field.kind) {
      if (before.name !== field.name) delete tried[before.name]
      if (field.name) tried[field.name] = sampleOf(field)
    } else if (before.name !== field.name) {
      tried[field.name] = tried[before.name]!
      delete tried[before.name]
    }
    rows = rows.with(index, { ...rows[index]!, field })
    changed()
  }
  async function act(index: number, what: string): Promise<void> {
    const { at } = changeFields(fields, `${what}:${index}`)
    const name = fields[index]?.label.trim() || 'The field'
    const next = [...rows]
    if (what === 'add') next.push({ ...keyed({ name: '', label: '', kind: 'text', start: '', help: '', required: false }), open: true })
    else {
      const [row] = next.splice(index, 1)
      if (what !== 'remove') next.splice(at!, 0, row!)
    }
    rows = next
    said = what === 'remove' ? `${name} is removed` : what === 'add' ? '' : `${name} is now ${at! + 1} of ${next.length}`
    changed()
    await tick()
    const row = document.getElementById(`field-${at}`)
    const target = what === 'add' ? row?.querySelector<HTMLElement>('.input') : row?.querySelector<HTMLElement>(`[data-act="${what}"]`) ?? row?.querySelector<HTMLElement>('summary') ?? document.getElementById('add-field')
    target?.focus()
  }

  type Place = { part: string; line?: number; column?: number; field?: number; of?: string }
  async function goTo({ part, line, column, field, of }: Place): Promise<void> {
    if (part === 'code') return codeField.goTo({ line, column })
    if (part === 'css') return cssField.goTo({ line, column })
    if (part === 'fields' && field !== undefined) {
      if (rows[field]) rows = rows.with(field, { ...rows[field], open: true })
      await tick()
      return (document.querySelector<HTMLElement>(of === 'start' ? `[name="f${field}.start"]` : `#field-${field}-${of ?? 'label'}`) ?? document.querySelector<HTMLElement>(`#field-${field} summary`))?.focus()
    }
    document.getElementById(`set-${part}`)?.focus()
  }
  const placeOf = ({ part, line, field }: Place) => (part === 'fields' ? `#field-${field}` : line ? `#${part}-${line}` : `#set-${part}`)
  const nameOf = ({ part, line, field }: Place) => (part === 'fields' ? `Field ${fields[field ?? 0]?.label.trim() || (field ?? 0) + 1}` : line ? `${PARTS[part as 'code']}, line ${line}` : PARTS[part as 'code'])

  async function publish(event: MouseEvent): Promise<void> {
    if (!live) return
    event.preventDefault()
    clearTimeout(timer)
    trying = ask()
    await trying
    // Whoever has to choose between two versions can still choose the other one.
    if (problems[0] && !data.newer) return goTo(problems[0])
    const query = queryOf(fields, tried)
    if (await saving.flush()) await goto(`${address}/publish${query && `?${query}`}`)
  }

  const unsaved = $derived(saving.pending)
  beforeNavigate(({ cancel, to, willUnload }) => {
    if (!unsaved || (!willUnload && to?.url.pathname === location.pathname)) return
    if (willUnload || !confirm('Leave without saving? Your last changes to the element will be gone.')) cancel()
  })
</script>

<svelte:head><title>{element.label} – {data.wiki?.name}</title></svelte:head>

<div class="screen">
  <!-- Pressing Enter in a field uses the first button of its form, which must only save. -->
  <button class="hidden" form="element" tabindex="-1" aria-hidden="true">Save draft</button>
  <header>
    <h1>{element.label}</h1>
    <p class="more"><span>{onPages(data.pages)}</span><span>In code <code>:::{element.name}</code>, <a href="{address}/rename">rename</a></span></p>
    {#if data.pages === 0}<p class="help">To put it on a page, edit the page and choose {element.label} under Add, or write <code>:::{element.name}</code> in its code.</p>{/if}
    <div class="actions">
      <button class="button" form="element" formaction="?/publish" onclick={publish}>Publish…</button>
      <a class="button quiet" href="{address}/versions">Versions</a>
      <a class="button quiet" href="/-/elements">All elements</a>
      <a class="button quiet" href="{address}/delete">Delete</a>
    </div>
    <CssOff off={data.cssOff} />
    {#if data.newer}<Notice><p>{data.newer.by ?? 'Someone'} published another version after you started. When you publish yours, you see what is different and can choose.</p></Notice>{/if}
    {#if data.others.length > 0}<p class="help">{new Intl.ListFormat('en-GB').format(data.others.map(({ username }) => username))} {data.others.length === 1 ? 'has a draft' : 'have drafts'} of this element as well.</p>{/if}
    <Problem {result} />
    {#if live ? saving.saved > 0 : draft}
      {#if !live}<p>Your draft is saved. Readers still see version {element.number}.</p>{/if}
      <details>
        <summary>Discard draft</summary>
        <form class="stack" method="post" action="?/discard" onsubmit={() => saving.stop()}>
          <p>What you changed since version {element.number} will be gone.</p>
          <button class="button quiet">Discard it</button>
        </form>
      </details>
    {/if}
  </header>

  <form id="element" class="sides" method="post" action="?/save" novalidate onsubmit={(event) => { if (!live) return; event.preventDefault(); void saving.flush() }}>
    <input type="hidden" name="base" value={base}>
    <input type="hidden" name="saved" value={saved}>
    <input type="hidden" name="fields" value={rows.length}>
    <datalist id="element-images">{#each data.names as name (name)}<option value={name}></option>{/each}</datalist>
    <datalist id="element-colors">{#each PALETTE as color (color)}<option value={color}></option>{/each}</datalist>

    <div class="stack">
      <div role="status">{#if problems.length > 0}<p class="wrong">{problems.length === 1 ? 'One mistake keeps' : `${problems.length} mistakes keep`} this from being published</p>{/if}</div>
      {#if problems.length > 0}
        <ul class="mistakes">
          {#each problems.slice(0, 20) as problem, index (index)}
            <li><a href={placeOf(problem)} onclick={(event) => { if (live) { event.preventDefault(); void goTo(problem) } }}>{nameOf(problem)}</a>: {problem.message}</li>
          {/each}
        </ul>
      {/if}
      <div class="narrow">
        <label class="label" for="set-label">Name</label>
        <input class="input" id="set-label" name="label" value={label} maxlength={60} autocomplete="off" aria-invalid={of('label').length > 0 || undefined} aria-describedby={of('label').length > 0 ? 'wrong-label' : undefined} oninput={(event) => { label = event.currentTarget.value; changed() }}>
        {#each of('label') as { message } (message)}<p class="wrong" id="wrong-label">{message}</p>{/each}
      </div>
      <div class="narrow">
        <label class="label" for="set-about">Description</label>
        <input class="input" id="set-about" name="about" value={about} maxlength={200} autocomplete="off" aria-describedby="about-help" oninput={(event) => { about = event.currentTarget.value; changed() }}>
        <p class="help" id="about-help">Helps people choose the right element.</p>
      </div>

      <div>
        <h2>Fields</h2>
        <p class="help">What people fill in when they use the element.</p>
        {#if rows.length > 0}
          <ol aria-label="Fields">
            {#each rows as row, index (row.key)}
              <FieldRow field={row.field} {index} count={rows.length} others={fields.filter((_, other) => other !== index)} problems={of('fields').filter(({ field }) => field === index)} {live} bind:open={() => row.open, (open) => { rows = rows.map((other) => (other.key === row.key ? { ...other, open } : other)) }}
                change={(field) => setField(index, field)} act={(what) => void act(index, what)} insert={() => codeField.insert(`[${row.field.name}]`)} />
            {/each}
          </ol>
        {/if}
        <p class="hidden" role="status">{said}</p>
        {#if rows.length < MOST_FIELDS}<button class="button quiet add" id="add-field" name="do" value="add" onclick={(event) => { if (live) { event.preventDefault(); void act(rows.length, 'add') } }}>Add a field</button>
        {:else}<p class="help">An element can have {MOST_FIELDS} fields.</p>{/if}
      </div>

      <div>
        <h2><label for="set-code">Code</label></h2>
        <p class="help" id="code-help">What the element consists of. <code>[content]</code> on a line of its own is where people write freely.</p>
        <CodeField bind:this={codeField} id="set-code" name="code" label="Code" text={code} describedBy="code-help" rows={16} {live} change={(text) => { code = text; changed() }}
          marks={[...of('code'), ...hints.map((hint) => ({ ...hint, hint: true }))]} />
        <Problems problems={of('code')} place="the code" anchor="code" goTo={live ? (place) => codeField.goTo(place) : undefined} />
        {#if hints.length > 0}
          <h3>Hints</h3>
          <ul class="mistakes">{#each hints as hint, index (index)}<li>{#if live}<button type="button" class="button link" onclick={() => codeField.goTo(hint)}>Line {hint.line}: {hint.message}</button>{:else}Line {hint.line}: {hint.message}{/if}</li>{/each}</ul>
        {/if}
        <CodeHelp insert={live ? (text) => codeField.insert(text) : undefined} />
      </div>

      <div>
        <h2><label for="set-css">CSS</label></h2>
        <p class="help" id="css-help">Optional. It counts inside this element only, which has the class <code>.ws-own</code>. The theme of the wiki wins over it.</p>
        <CodeField bind:this={cssField} id="set-css" name="css" label="CSS" language="css" text={css} describedBy="css-help" rows={8} {live} change={(text) => { css = text; changed() }} marks={of('css')} />
        <Problems problems={of('css')} place="the CSS" anchor="css" goTo={live ? (place) => cssField.goTo(place) : undefined} />
        <details class="names"><summary>Names for CSS</summary><CssNames insert={live ? (name) => cssField.insert(name) : undefined} /></details>
      </div>
      <div class="save">
        {#if live}<SaveState {saving} what="element" number={element.number} draft={draft !== null} />{:else}<button class="button">Save draft</button>{/if}
      </div>
    </div>

    <section id="look" aria-labelledby="try-title">
      <h2 id="try-title">Try it with</h2>
      <div class="values">
        {#each fields.filter(({ name }, index) => name !== '' && fields.findIndex((field) => field.name === name) === index) as field (field.name)}
          <input type="hidden" name="has.{field.name}" value="1">
          <Value {field} label={field.label.trim() || field.name} name="v.{field.name}" value={tried[field.name] ?? sampleOf(field)} change={(value) => { tried[field.name] = value; look(250) }} />
        {:else}<p class="help">The element has no fields to fill in yet.</p>{/each}
      </div>
      {#if !live}<button class="button quiet" name="do" value="look">Save and show</button>{/if}
      {#if view}
        {#if old}<p class="help">This is how it looked before the mistake.</p>{/if}
        <PreviewFrame label="Preview of the element"><Canvas><PageBody {...view} /></Canvas></PreviewFrame>
      {:else}<p>It can be shown once the mistakes are gone.</p>{/if}
    </section>
  </form>
</div>

<style>
  header { display: grid; gap: 14px; margin-bottom: 28px; }
  header p { margin: 0; }
  .more { display: flex; flex-wrap: wrap; gap: 2px 22px; overflow-wrap: anywhere; }
  header form { margin-top: 12px; }
  summary { width: fit-content; padding: 4px 0; cursor: pointer; text-decoration: underline; text-underline-offset: .16em; }
  .sides { display: grid; gap: 44px; }
  .sides > * { min-width: 0; }
  h2 { margin: 0 0 4px; }
  h3 { margin: 16px 0 0; font-size: 16px; }
  .stack > div + div > h2 { margin-top: 20px; }
  .help { margin: 0 0 8px; }
  ol { margin: 14px 0 0; padding: 0; border-bottom: 1px solid var(--line); list-style: none; }
  .add { margin-top: 16px; }
  .mistakes { margin: 6px 0 0; padding: 0; list-style: none; }
  .mistakes li { padding: 3px 0; overflow-wrap: anywhere; }
  .mistakes button { text-align: left; }
  .names { margin-top: 12px; }
  .save { position: sticky; bottom: 0; z-index: 1; padding: 12px 0; background: var(--paper); }
  section { display: grid; gap: 14px; align-content: start; }
  section > :global(*) { min-width: 0; }
  .values { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr)); gap: 14px 20px; }
  @media (min-width: 1000px) {
    .sides { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 40px; }
    section { position: sticky; top: 0; align-self: start; max-height: 100dvh; overflow-y: auto; padding: 4px 4px 24px 32px; border-left: 1px solid var(--line); }
  }
</style>
