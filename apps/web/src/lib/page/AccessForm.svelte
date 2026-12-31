<script lang="ts">
  import type { Overrides } from '@wikistead/core'
  import type { Snippet } from 'svelte'
  import Notice from '#lib/look/Notice.svelte'
  import Problem from '#lib/look/Problem.svelte'
  import { AUDIENCES } from '#lib/roles.ts'
  import type { FormResult } from '#lib/server/forms.ts'
  import { submit } from '#lib/submit.ts'
  import type { RuleView } from './access.ts'

  /** `before` are the saved rules, `about` a warning for those who open something to more people. */
  let { rules, before, about, result, children }: { rules: RuleView[]; before: Overrides; about: string; result: FormResult | null; children: Snippet } = $props()

  const saved = $derived(result?.problem?.code === 'settings-changed' ? result.problem.details.current as Overrides : null)
  const chosen = $derived((rule: RuleView) => (result?.values ? result.values[rule.action] ?? '' : rule.value))
  const problemOf = $derived((action: string) => (result?.problem?.field === action ? result.problem.message : null))
  const inherited = ({ inherited: { from, role } }: RuleView) => `As ${from}: ${AUDIENCES[role]}`
</script>

<form class="stack" method="post" {@attach submit({ keep: true })}>
  {@render children()}
  {#if result?.done}<Notice status><p>Permissions saved.</p></Notice>{/if}
  <Problem {result} fields={rules.map(({ action }) => action)} />
  {#if saved}<p>What they saved is shown wherever it differs from your choice. Saving again uses your choices.</p>{/if}
  <input type="hidden" name="before" value={JSON.stringify(saved ?? before)}>
  <input type="hidden" name="actions" value={rules.map(({ action }) => action).join(',')}>
  <div class="rules">
    {#each rules as rule (rule.action)}
      <div class="rule">
        <label for="may-{rule.action}">{rule.label}</label>
        <div>
          <select class="select" id="may-{rule.action}" name={rule.action} value={chosen(rule)}
            aria-describedby={rule.action === 'view' ? 'about-view' : undefined} aria-invalid={problemOf(rule.action) ? 'true' : undefined}>
            <option value="" selected={chosen(rule) === ''}>{inherited(rule)}</option>
            {#each rule.roles as role (role)}<option value={role} selected={role === chosen(rule)}>{AUDIENCES[role]}</option>{/each}
          </select>
          {#if rule.action === 'view'}<p class="help" id="about-view">{about}</p>{/if}
          {#if problemOf(rule.action)}<p class="wrong">{problemOf(rule.action)}</p>{/if}
          {#if saved && (saved[rule.action] ?? '') !== chosen(rule)}<p class="saved">Now saved: {saved[rule.action] ? AUDIENCES[saved[rule.action]!] : inherited(rule)}</p>{/if}
        </div>
      </div>
    {/each}
  </div>
  <button class="button">Save permissions</button>
</form>

<style>
  .rules { max-width: 48rem; }
  .rule { display: grid; grid-template-columns: 11rem minmax(0, 1fr); gap: 4px 20px; align-items: start; padding: 10px 0; border-top: 1px solid var(--line); }
  label { padding-top: 8px; font-weight: 650; }
  .saved { margin-top: 5px; padding: 4px 10px; background: var(--yellow); font-size: 15px; width: fit-content; }
  @media (max-width: 560px) { .rule { grid-template-columns: minmax(0, 1fr); } }
</style>
