import { redirect, type RequestEvent } from '@sveltejs/kit'
import { parsePageName } from '@wikistead/core'
import { coreRegistry, type PageDocument } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'
import { renderDocument } from '@wikistead/render'
import { core } from './app.ts'
import { formAction } from './forms.ts'
import { render, showBody } from './pages.ts'
import { currentWiki } from './place.ts'

/** What the editor of a theme shows it on. */
export type ShownPage = { kind: 'list' } | { kind: 'page'; title: string; html: string; css: string; sheets: string[] }

const EVERYTHING = `:::infobox{title="Info box" image="sample.svg" color="teal"}
**Kind:** Lighthouse

**Height:** 31 m

**Built:** 1861
:::

Most pages are text like this, with **bold words**, *slanted ones*, and [a link](/a-page) here and there. A link can also lead to [a page that nobody has written yet](/missing). Long paragraphs show how much space there is between lines, and how far the eye has to travel from the end of one to the start of the next.:footnote[Footnotes stand at the end of the page.]

## A heading

> A quotation stands a little apart from the text around it.

- A list
- with a second line
  - and one below it

### A smaller heading

:::box{title="A box" color="orange"}
Something to look out for, with [a link](/a-page).
:::

:::box{title="Another box" color="blue" border="thin"}
Something good to know. Names of files look like \`this\`.
:::

| Day | Opens | Closes |
| - | -: | -: |
| Monday | 06:10 | 11:25 |
| Tuesday | 06:55 | 12:15 |
| Wednesday | 07:40 | 13:00 |

::image{file="sample.svg" alt="" caption="An image with a caption" width="60%" align="center"}

---

::::tabs
:::tab{title="First tab"}
What the open tab says.
:::

:::tab{title="Second tab"}
What the other tab says.
:::
::::

:::collapsible{title="A section that can be opened"}
More text.
:::

#### The smallest heading

\`\`\`text
Code keeps its spaces,
  and has a background of its own.
\`\`\`
`
/** Headings and notes would share their ids with the screen around the page. Text cannot contain the quotes, so this finds only attributes. */
const withoutIds = (html: string) => html.replace(/ id="[^"]*"/g, '')

export const everything = (() => {
  const result = parseMarkup(EVERYTHING, coreRegistry)
  if (!result.ok) throw new Error(`The page with every element cannot be read: ${result.problems[0]!.message}`)
  const { html, css } = renderDocument(result.document as PageDocument, {
    registry: coreRegistry, pageExists: (path) => path !== '/missing', resolveFile: () => ({ url: '/sample.svg', width: 640, height: 400 }),
  })
  return { kind: 'page' as const, title: 'A page with every element', html: withoutIds(html), css, sheets: [] as string[] }
})()

/** Finds what `?show=` and `?page=` ask for. Null for a page that this person cannot read. */
export async function readShown(event: RequestEvent, wikiId: string): Promise<ShownPage | null> {
  const show = event.url.searchParams.get('show')
  if (show === 'list') return { kind: 'list' }
  let shown = everything
  if (show === 'page') {
    const { actor } = event.locals
    const address = parsePageName(event.url.searchParams.get('page') ?? '')
    const found = address && await core.pages.find(actor, wikiId, address, { published: true })
    if (found?.kind !== 'page') return null
    const { html, css, sheets } = await render(event, wikiId, found.page.document, { published: true })
    shown = { kind: 'page', title: found.page.title, html: withoutIds(html), css, sheets }
  }
  showBody(event, shown)
  return shown
}

/** Publishes an earlier version of a theme again. */
export const bringBack = formAction<RequestEvent & { params: { id: string } }>(async (event, field) => {
  const { number } = await core.themes.bringBack(event.locals.actor, (await currentWiki(event)).id, event.params.id, Number(field('number')))
  redirect(303, `/-/themes/${event.params.id}/versions?published=${number}`)
})
