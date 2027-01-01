<script lang="ts">
  import Swatch from './Swatch.svelte'
  import { PART_NAMES } from './values.ts'
  import type { Warning } from './warnings.ts'

  /** What not everyone can read or see. Without scripts, the links lead down to the controls. */
  interface Props {
    warnings: Warning[]
    /** With scripts: opens the control of a setting. */
    open?(setting: string): void
    /** With scripts: does what the button says. */
    fix?(setting: string): void
    /** Leaves out the buttons, and the links if it is null. */
    controls?: string | null
  }
  let { warnings, open, fix, controls = '' }: Props = $props()

  const placeOf = ({ part, label }: Warning) => (part ? `${PART_NAMES[part]}, ${label}` : label)
  const act = (event: MouseEvent, setting: string, how?: (setting: string) => void) => {
    if (!how) return
    event.preventDefault()
    how(setting)
  }
</script>

<!-- Only the number is read out, when it changes. -->
<p class="hidden" role="status">{warnings.length === 0 ? '' : warnings.length === 1 ? '1 warning' : `${warnings.length} warnings`}</p>
{#if warnings.length > 0}
  <details class="warnings" open>
    <summary>{warnings.length === 1 ? '1 warning' : `${warnings.length} warnings`}</summary>
    <ul>
      {#each warnings as warning (`${warning.setting} ${warning.words}`)}
        <li>
          {#if controls === null}<strong>{placeOf(warning)}:</strong>
          {:else}<a href="{controls}#set-{warning.setting}" onclick={(event) => act(event, warning.setting, open)}>{placeOf(warning)}</a>:{/if}
          {warning.words}
          {#if controls === '' && warning.fix}
            <button class="button quiet" form="theme" name="fix" value={warning.setting} formnovalidate onclick={(event) => act(event, warning.setting, fix)}>
              {#if warning.fix === true}Put a plain color behind it{:else}Use {warning.fix} <Swatch color={warning.fix} /><span class="hidden"> for {warning.label}</span>{/if}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  </details>
{/if}

<style>
  .warnings { margin-bottom: 24px; padding: 12px 16px; background: var(--yellow); }
  summary { font-weight: 650; cursor: pointer; }
  ul { display: grid; gap: 12px; margin: 10px 0 0; padding: 0; list-style: none; }
  li { overflow-wrap: anywhere; }
  .button { display: flex; gap: 8px; align-items: center; margin-top: 6px; padding: 4px 12px; font-size: 16px; }
</style>
