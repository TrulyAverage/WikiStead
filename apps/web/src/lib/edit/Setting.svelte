<script lang="ts">
  import { checkSetting, checkValue, type Field, OWN_LIMITS, PALETTE, type SettingDeclaration, type SettingValue } from '@wikistead/document'
  import type { Assets, Picture } from '@wikistead/editor/visual'
  import { createPageSearch, type FoundPage } from './page-search.ts'

  /** The control for one setting of an element, or for one field of an element that the wiki made itself, whose values are text. */
  interface Props {
    declaration: SettingDeclaration | Field
    name: string
    value: SettingValue
    change(value: SettingValue): void
    warning?: string | null
    help?: string
    assets: Assets
    choose(): void
  }
  let { declaration, name, value, change, warning = null, help = '', assets, choose }: Props = $props()

  const id = $props.id()
  const field = $derived('name' in declaration ? declaration : null)
  const { label, kind } = $derived(declaration)
  const required = $derived('required' in declaration && declaration.required === true)
  const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)
  const check = (value: SettingValue) => ('name' in declaration ? checkValue(declaration, String(value)) : checkSetting(declaration, value))
  /** What can be chosen. Without a choice, a field is empty. */
  const options = $derived.by(() => {
    if (declaration.kind !== 'choice') return []
    if (!field) return declaration.options!.map((value) => ({ value, text: capital(value) }))
    return [...(required && value !== '' ? [] : [{ value: '', text: 'Nothing' }]), ...field.options!.map((value) => ({ value, text: value }))]
  })

  /** What the field shows. It differs from the page only while its value is not allowed. */
  let shown = $derived(value)
  const problem = $derived(check(shown))
  function set(next: SettingValue): void {
    shown = next
    if (check(next) === null && next !== value) change(field ? String(next) : next)
  }
  const described = $derived([problem && `${id}-wrong`, warning && `${id}-warning`, help && `${id}-help`].filter(Boolean).join(' ') || undefined)

  /** Whether the field for a color code is open. */
  let other = $derived(typeof shown === 'string' && shown.startsWith('#'))

  const UNITS = [['%', '% of the width'], ['rem', 'times the text size'], ['px', 'pixels']] as const
  let unit = $derived(UNITS.find(([unit]) => String(value).endsWith(unit))?.[0] ?? '%')
  const amount = $derived(String(shown).replace(/(%|rem|px)$/, ''))
  const setLength = (amount: string) => set(amount === '' ? '' : `${amount}${unit}`)

  let pages: FoundPage[] = $state.raw([])
  const search = createPageSearch((found) => { pages = found })

  let picture: Picture | null | undefined = $state.raw(null)
  $effect(() => {
    if (kind !== 'image') return
    const look = () => { picture = value ? assets.picture(String(value)) : null }
    look()
    return assets.listen(look)
  })
</script>

{#snippet notes()}
  {#if problem}<p class="wrong" id="{id}-wrong">{problem}</p>{/if}
  {#if warning}<p class="warning" id="{id}-warning">{warning}</p>{/if}
  {#if help}<p class="help" id="{id}-help">{help}</p>{/if}
{/snippet}

<!-- The attribute `form` keeps these fields out of the form around them, which saves the page. -->
<div data-setting={name}>
  {#if kind === 'text'}
    <label class="label" for={id}>{label}</label>
    <input {id} form="settings" class="input" type="text" autocomplete="off" value={shown} {required}
      maxlength={field ? OWN_LIMITS.valueLength : undefined} aria-invalid={problem ? 'true' : undefined} aria-describedby={described} oninput={(event) => set(event.currentTarget.value)}>
    {@render notes()}
  {:else if kind === 'link'}
    <label class="label" for={id}>{label}</label>
    <input {id} form="settings" class="input" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" value={shown} {required} maxlength={OWN_LIMITS.valueLength} list="{id}-pages"
      aria-invalid={problem ? 'true' : undefined} aria-describedby={described} oninput={(event) => { set(event.currentTarget.value.trim()); search(String(shown).replace(/^\//, '')) }}>
    <datalist id="{id}-pages">{#each pages as { title, address } (address)}<option value={address}>{title}</option>{/each}</datalist>
    {@render notes()}
  {:else if field && kind === 'number'}
    <label class="label" for={id}>{label}</label>
    <input {id} form="settings" class="input small" type="text" inputmode="decimal" autocomplete="off" value={shown} {required}
      aria-invalid={problem ? 'true' : undefined} aria-describedby={described} oninput={(event) => set(event.currentTarget.value.trim())}>
    {@render notes()}
  {:else if declaration.kind === 'number' && 'min' in declaration}
    <label class="label" for={id}>{label}</label>
    <input {id} form="settings" class="input small" type="number" min={declaration.min} max={declaration.max} value={shown}
      aria-invalid={problem ? 'true' : undefined} aria-describedby={described} oninput={(event) => set(event.currentTarget.value === '' ? '' : Number(event.currentTarget.value))}>
    {@render notes()}
  {:else if kind === 'toggle'}
    <label class="check"><input form="settings" type="checkbox" checked={shown === true} aria-describedby={described} onchange={(event) => set(event.currentTarget.checked)}> {label}</label>
    {@render notes()}
  {:else if kind === 'choice' && options.length > 4}
    <label class="label" for={id}>{label}</label>
    <select {id} form="settings" class="select" value={shown} aria-describedby={described} onchange={(event) => set(event.currentTarget.value)}>
      {#each options as { value, text } (value)}<option {value}>{text}</option>{/each}
    </select>
    {@render notes()}
  {:else if kind === 'choice'}
    <fieldset aria-describedby={described}>
      <legend class="label">{label}</legend>
      <div class="choices">
        {#each options as { value, text } (value)}
          <label><input form="settings" type="radio" name="{id}-choice" {value} checked={shown === value} onchange={() => set(value)}><span>{text}</span></label>
        {/each}
      </div>
      {@render notes()}
    </fieldset>
  {:else if kind === 'color'}
    <fieldset aria-describedby={described}>
      <legend class="label">{label}</legend>
      <div class="swatches">
        <label title="None"><input form="settings" type="radio" name="{id}-color" checked={shown === '' && !other} onchange={() => { other = false; set('') }}><span class="none"></span><span class="hidden">None</span></label>
        {#each PALETTE as color (color)}
          <label title={capital(color)} class="ws-color-{color}"><input form="settings" type="radio" name="{id}-color" checked={shown === color} onchange={() => { other = false; set(color) }}><span></span><span class="hidden">{capital(color)}</span></label>
        {/each}
        <label class="other"><input form="settings" type="radio" name="{id}-color" checked={other} onchange={() => { other = true }}>Other</label>
      </div>
      {#if other}
        <div class="row">
          <input form="settings" type="color" aria-label="{label}, chosen from all colors" value={problem === null && shown !== '' ? shown : '#13767a'} oninput={(event) => set(event.currentTarget.value)}>
          <input form="settings" class="input" type="text" aria-label="{label} code" placeholder="#1a7f8e" autocomplete="off" spellcheck="false" value={String(shown).startsWith('#') ? shown : ''}
            aria-invalid={problem ? 'true' : undefined} oninput={(event) => set(event.currentTarget.value.trim())}>
        </div>
      {/if}
      {@render notes()}
    </fieldset>
  {:else if kind === 'length'}
    <label class="label" for={id}>{label}</label>
    <div class="row">
      <input {id} form="settings" class="input small" type="text" inputmode="decimal" autocomplete="off" value={amount} placeholder="Auto"
        aria-invalid={problem ? 'true' : undefined} aria-describedby={described} oninput={(event) => setLength(event.currentTarget.value.trim())}>
      <select form="settings" class="select" aria-label="Unit of {label.toLowerCase()}" value={unit} onchange={(event) => { unit = event.currentTarget.value as typeof unit; setLength(amount) }}>
        {#each UNITS as [value, text] (value)}<option {value}>{text}</option>{/each}
      </select>
    </div>
    {@render notes()}
  {:else if kind === 'image'}
    <p class="label" id="{id}-name">{label}</p>
    {#if picture}<img src={picture.url} width={picture.width} height={picture.height} alt="">{/if}
    {#if value}<p class="file">{value}</p>{/if}
    <div class="actions" role="group" aria-labelledby="{id}-name">
      <button type="button" class="button quiet" onclick={choose}>Choose image</button>
      {#if value && !required}<button type="button" class="button link" onclick={() => set('')}>Remove image</button>{/if}
    </div>
    {@render notes()}
  {/if}
</div>

<style>
  .small { width: 6rem; }
  .row { display: flex; gap: 8px; align-items: stretch; }
  .row .select { flex: 1; min-width: 0; }
  .choices { display: flex; flex-wrap: wrap; border: 2px solid var(--ink); }
  .choices label { flex: 1 1 auto; cursor: pointer; }
  .choices input { position: absolute; opacity: 0; }
  .choices span { display: block; padding: 6px 9px; text-align: center; font-size: 15px; }
  .choices :checked + span { background: var(--ink); color: var(--paper); }
  .choices :focus-visible + span { outline: 3px solid var(--red); outline-offset: 2px; }
  .swatches { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .swatches label { position: relative; cursor: pointer; }
  .swatches label:not(.other) input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
  .swatches span:not(.hidden) { display: grid; place-items: center; width: 34px; height: 34px; background: var(--ws-accent); }
  .swatches span.none:not(.hidden) { border: 2px solid var(--ink); background: linear-gradient(to top right, transparent 47%, var(--ink) 47% 53%, transparent 53%); }
  .swatches :checked + span { outline: 2px solid var(--ink); outline-offset: 2px; }
  .swatches :checked + span:not(.none)::after { content: ''; width: 9px; height: 16px; margin-top: -5px; border: solid #fff; border-width: 0 3px 3px 0; transform: rotate(45deg); }
  .swatches :focus-visible + span { outline: 3px solid var(--red); outline-offset: 3px; }
  .other { display: flex; gap: 8px; align-items: center; min-height: 34px; }
  .other input { width: 20px; height: 20px; margin: 0; accent-color: var(--red); }
  .swatches + .row { margin-top: 10px; }
  [type='color'] { flex: none; width: 48px; height: auto; min-height: 44px; padding: 3px; border: 2px solid var(--ink); background: var(--paper); }
  .warning { margin-top: 5px; padding: 6px 10px; background: var(--yellow); font-size: 15px; }
  .help { margin-top: 5px; }
  img { display: block; width: 100%; height: 8rem; object-fit: contain; background: var(--soft); }
  .file { margin: 6px 0 10px; font-size: 15px; }
</style>
