<script lang="ts">
  import '@wikistead/render/base.css'
  import { page } from '$app/state'
  import { useElements } from '#lib/look/elements.ts'
  import { addBelow } from '#lib/look/theme.svelte.ts'
  import { enhancePage } from './tabs.ts'

  /** A rendered page. `html` comes from the renderer, which escapes everything people wrote. `own` is CSS of an element that is not published. */
  let { html, css, sheets = [], own = '' }: { html: string; css: string; sheets?: string[]; own?: string } = $props()

  // The first answer brings the rules in a style element that the security policy allows by its hash. Later pages come
  // without a new policy, so their rules are added by script.
  $effect(() => {
    if (!css) return
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(css)
    document.adoptedStyleSheets.push(sheet)
    document.getElementById('page-css')?.remove()
    return () => { document.adoptedStyleSheets = document.adoptedStyleSheets.filter((other) => other !== sheet) }
  })

  // Whoever turned the theme off does not want the looks of elements either.
  const used = $derived(page.data.look?.plain ? '' : sheets.join(' '))
  $effect(() => (used ? useElements(used.split(' ')) : undefined))
  $effect(() => (own ? addBelow(own) : undefined))
</script>

{#key html}<div class="ws-page" {@attach enhancePage}>{@html html}</div>{/key}
