<script lang="ts">
  /** A list of keys for the visual editor. */
  let dialog: HTMLDialogElement
  let apple = $state(false)
  export function open(): void {
    apple = /Mac|iPhone|iPad/.test(navigator.platform)
    dialog.showModal()
  }
  const mod = $derived(apple ? 'Command' : 'Ctrl')
  const alt = $derived(apple ? 'Option' : 'Alt')
  const keys = $derived([
    ['/', 'Add an element'],
    [`${mod} B`, 'Bold'],
    [`${mod} I`, 'Italic'],
    [`${mod} K`, 'Link'],
    [`${mod} E`, 'Code in text'],
    [`${mod} ${alt} 2 to 4`, 'Heading'],
    [`${mod} ${alt} 0`, 'Paragraph'],
    [`${mod} ]`, 'Indent a list'],
    [`${mod} [`, 'Outdent a list'],
    ['Shift Enter', 'New line in a paragraph'],
    [`${mod} Enter`, 'Paragraph below the element'],
    [`${mod} Shift Enter`, 'Paragraph above the element'],
    [`${mod} Shift V`, 'Paste without formatting'],
    [`${alt} Shift Up or Down`, 'Move the element'],
    ['Escape', 'Select the element around the cursor'],
    [`${mod} Z`, 'Undo'],
    [`${mod} Shift Z`, 'Redo'],
  ])
</script>

<dialog bind:this={dialog} aria-labelledby="shortcuts-title">
  <header>
    <h2 id="shortcuts-title">Keyboard shortcuts</h2>
    <button type="button" class="button quiet" onclick={() => dialog.close()}>Close</button>
  </header>
  <dl>
    {#each keys as [key, name] (key)}<div><dt>{name}</dt><dd>{key}</dd></div>{/each}
  </dl>
</dialog>

<style>
  dialog { width: min(34rem, calc(100vw - 24px)); max-height: calc(100dvh - 24px); padding: 0; border: 2px solid var(--ink); background: var(--paper); color: var(--ink); }
  dialog::backdrop { background: rgb(23 52 59 / 55%); }
  header { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 16px 24px; border-bottom: 1px solid var(--line); }
  dl { margin: 0; padding: 12px 24px 20px; }
  dl div { display: flex; justify-content: space-between; gap: 20px; padding: 7px 0; border-bottom: 1px solid var(--line); }
  dd { margin: 0; font-weight: 650; text-align: right; }
</style>
