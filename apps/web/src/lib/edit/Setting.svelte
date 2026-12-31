<script lang="ts">
  import { checkSetting, PALETTE, type SettingDeclaration, type SettingValue } from '@wikistead/document'
  import type { Assets, Picture } from '@wikistead/editor/visual'

  /** The control for one setting of an element. Its kind comes from the declaration. */
  interface Props {
    declaration: SettingDeclaration
    name: string
    value: SettingValue
    change(value: SettingValue): void
    warning?: string | null
    help?: string
    assets: Assets
    choose(take: (file: string) => void): void
  }
  let { declaration, name, value, change, warning = null, help = '', assets, choose }: Props = $props()

  const id = $props.id()
  const { label, kind } = $derived(declaration)
  const required = $derived('required' in declaration && declaration.required === true)
  const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1)

  /** What the field shows. It differs from the page only while its value is not allowed. */
  let shown = $derived(value)
  const problem = $derived(checkSetting(declaration, shown))
  function set(next: SettingValue): void {
    shown = next
    if (checkSetting(declaration, next) === null && next !== value) change(next)
  }
  const described = $derived([problem && `${id}-wrong`, warning && `${id}-warning`, help && `${id}-help`].filter(Boolean).join(' ') || undefined)

  /** Whether the field for a color code is open. */
  let other = $derived(typeof shown === 'string' && shown.startsWith('#'))

  const UNITS = [['%', '% of the width'], ['rem', 'times the text size'], ['px', 'pixels']] as const
  let unit = $derived(UNITS.find(([unit]) => String(value).endsWith(unit))?.[0] ?? '%')
  const amount = $derived(String(shown).replace(/(%|rem|px)$/, ''))
  const setLength = (amount: string) => set(amount === '' ? '' : `${amount}${unit}`)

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
      aria-invalid={problem ? 'true' : undefined} aria-describedby={described} oninput={(event) => set(event.currentTarget.value)}>
    {@render notes()}
  {:else if declaration.kind === 'number'}
    <label class="label" for={id}>{label}</label>
    <input {id} form="settings" class="input small" type="number" min={declaration.min} max={declaration.max} value={shown}
      aria-invalid={problem ? 'true' : undefined} aria-describedby={described} oninput={(event) => set(event.currentTarget.value === '' ? '' : Number(event.currentTarget.value))}>
    {@render notes()}
  {:else if kind === 'toggle'}
    <label class="check"><input form="settings" type="checkbox" checked={shown === true} onchange={(event) => set(event.currentTarget.checked)}> {label}</label>
  {:else if declaration.kind === 'choice' && declaration.options.length > 4}
    <label class="label" for={id}>{label}</label>
    <select {id} form="settings" class="select" value={shown} onchange={(event) => set(event.currentTarget.value)}>
      {#each declaration.options as option (option)}<option value={option}>{capital(option)}</option>{/each}
    </select>
  {:else if declaration.kind === 'choice'}
    <fieldset>
      <legend class="label">{label}</legend>
      <div class="choices">
        {#each declaration.options as option (option)}
          <label><input form="settings" type="radio" name="{id}-choice" value={option} checked={shown === option} onchange={() => set(option)}><span>{capital(option)}</span></label>
        {/each}
      </div>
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
      <button type="button" class="button quiet" onclick={() => choose((file) => set(file))}>Choose image</button>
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
  img { display: block; width: 100%; height: 8rem; object-fit: contain; background: #eef3f3; }
  .file { margin: 6px 0 10px; font-size: 15px; }
</style>
