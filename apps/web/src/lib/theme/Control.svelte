<script lang="ts">
  import { allValues, FONTS, themeSettings, type ThemeValues } from '@wikistead/theme'
  import type { Snippet } from 'svelte'
  import Swatch from './Swatch.svelte'
  import { focusSetting } from './live.ts'
  import { backTo, inWords, valueOf } from './values.ts'

  /** The control for one setting of a theme. It works in a plain form, and tells `change` about every input once scripts run. */
  interface Props {
    name: string
    values: ThemeValues
    /** The values readers see. */
    published: ThemeValues
    /** What was typed if it is not allowed, with the reason. */
    typed?: string
    wrong?: string
    live: boolean
    change(name: string, value: unknown, typed: string): void
    /** Shown instead of the field for the name of an image. */
    images?: Snippet<[string]>
    /** The line of the CSS that changes the same thing. */
    line?: number
    /** With scripts: goes to a line of the CSS. */
    openLine?(line: number): void
  }
  let { name, values, published, typed, wrong, live, change, images, line, openLine }: Props = $props()

  const setting = $derived(themeSettings[name]!)
  const value = $derived(valueOf(values, name))
  const id = $derived(`set-${name}`)
  const shown = $derived(typed ?? String(value))
  const described = $derived([line && `${id}-css`, wrong && `${id}-wrong`, setting.kind === 'number' && setting.unit && `${id}-unit`].filter(Boolean).join(' ') || undefined)
  const back = $derived(backTo(name, value, published))
  /** The color that is on the page, which can be that of another setting. */
  const color = $derived(setting.kind === 'color' ? String(allValues(values)[name]) : '')
  const set = (value: unknown, typed = String(value)) => change(name, value, typed)
  const isColor = (text: string) => /^#?[0-9a-f]{6}$/i.test(text)
  const setCode = (text: string) => set(isColor(text.trim()) ? `#${text.trim().replace('#', '').toLowerCase()}` : text.trim(), text)
  const setNumber = (text: string) => set(text === '' ? null : Number(text), text)

  function goBack(event: MouseEvent): void {
    if (!live) return
    event.preventDefault()
    change(name, back, String(back))
    // The button may be gone now.
    focusSetting(name)
  }
</script>

{#snippet notes()}
  {#if line}<p class="help" id="{id}-css">Your CSS changes this in <a href="#set-css" onclick={(event) => { if (openLine) { event.preventDefault(); openLine(line) } }}>line {line}</a>.</p>{/if}
  {#if wrong}<p class="wrong" id="{id}-wrong">{wrong}</p>{/if}
  {#if (back !== null && !(images && setting.kind === 'image' && back === '')) || wrong}
    {const target = $derived(back ?? value)}
    <button class="button link back" name="back" value={name} formnovalidate onclick={goBack}>
      Back to {inWords(name, target)}{#if setting.kind === 'color' && target !== ''}{' '}<Swatch color={String(target)} />{/if}<span class="hidden"> for {setting.label}</span>
    </button>
  {/if}
{/snippet}

<div class="control" data-setting={name}>
  {#if setting.kind === 'color'}
    <label class="label" for={id}>{setting.label}</label>
    <input type="hidden" name="was:{name}" value={color}>
    <div class="row">
      <input type="color" name="pick:{name}" aria-label="{setting.label}, chosen from all colors" value={color} oninput={(event) => set(event.currentTarget.value)}>
      <input class="input code" {id} name="set:{name}" value={typed ?? color} maxlength={20} autocomplete="off" autocapitalize="none" spellcheck="false"
        aria-invalid={wrong ? 'true' : undefined} aria-describedby={described} oninput={(event) => setCode(event.currentTarget.value)}>
    </div>
    {#if setting.follows}
      <label class="check"><input type="checkbox" name="same:{name}" checked={value === '' && typed === undefined} onchange={(event) => set(event.currentTarget.checked ? '' : color)}> Same as {themeSettings[setting.follows]!.label}</label>
    {/if}
  {:else if setting.kind === 'number'}
    <label class="label" for={id}>{setting.label}</label>
    <div class="row middle">
      <input class="input number" type="number" {id} name="set:{name}" value={shown} min={setting.min} max={setting.max} required
        aria-invalid={wrong ? 'true' : undefined} aria-describedby={described} oninput={(event) => setNumber(event.currentTarget.value)}>
      {#if setting.unit}<span id="{id}-unit">{setting.unit === 'px' ? 'pixels' : 'percent'}</span>{/if}
      {#if live}<input type="range" min={setting.min} max={setting.max} value={Number(value)} aria-label="{setting.label}, as a slider" oninput={(event) => set(Number(event.currentTarget.value))}>{/if}
    </div>
  {:else if setting.kind === 'toggle'}
    <label class="check"><input type="checkbox" {id} name="set:{name}" checked={value === true} aria-describedby={described} onchange={(event) => set(event.currentTarget.checked)}> {setting.label}</label>
  {:else if setting.kind === 'choice' && setting.options.length <= 4}
    <fieldset aria-describedby={described}>
      <legend class="label">{setting.label}</legend>
      <div class="choices">
        {#each setting.options as option, index (option.value)}
          <label><input type="radio" id={index === 0 ? id : undefined} name="set:{name}" value={option.value} checked={value === option.value} onchange={() => set(option.value)}> {option.label}</label>
        {/each}
      </div>
    </fieldset>
  {:else if setting.kind === 'choice' || setting.kind === 'font'}
    <label class="label" for={id}>{setting.label}</label>
    <select class="select" {id} name="set:{name}" {value} aria-describedby={described} onchange={(event) => set(event.currentTarget.value)}>
      {#if setting.kind === 'choice'}
        {#each setting.options as option (option.value)}<option value={option.value} selected={value === option.value}>{option.label}</option>{/each}
      {:else}
        <option value="" selected={value === ''}>Same as around it</option>
        {#each Object.entries(FONTS) as [font, { label }] (font)}<option class="font-{font}" value={font} selected={value === font}>{label}</option>{/each}
      {/if}
    </select>
  {:else}
    {#if images}{@render images(name)}
    {:else}
      <label class="label" for={id}>{setting.label}</label>
      <input class="input" {id} name="set:{name}" value={shown} list="theme-images" maxlength={150} autocomplete="off" autocapitalize="none" spellcheck="false"
        aria-invalid={wrong ? 'true' : undefined} aria-describedby={described} oninput={(event) => set(event.currentTarget.value.trim(), event.currentTarget.value)}>
    {/if}
  {/if}
  {@render notes()}
</div>

<style>
  .control { min-width: 0; }
  .row { display: flex; gap: 8px; align-items: stretch; }
  .middle { align-items: center; }
  [type='color'] { flex: none; width: 48px; height: auto; min-height: 44px; padding: 3px; border: 2px solid var(--ink); background: var(--paper); cursor: pointer; }
  .code { width: 8rem; }
  .number { flex: none; width: 6rem; }
  [type='range'] { flex: 1; min-width: 4rem; height: 28px; margin: 0; accent-color: var(--ink); }
  .choices { display: flex; flex-wrap: wrap; gap: 0 20px; }
  .choices label { display: flex; gap: 8px; align-items: center; padding: 4px 0; cursor: pointer; }
  .choices input { flex: none; width: 20px; height: 20px; margin: 0; accent-color: var(--red); }
  .select { width: 100%; }
  .back { display: inline-flex; gap: 6px; align-items: center; min-height: 28px; margin-top: 4px; font-size: 15px; text-align: left; overflow-wrap: anywhere; }
</style>
