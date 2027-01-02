import type { Field } from '@wikistead/document'
import type { ElementContent } from './content.ts'

const field = (name: string, label: string, kind: Field['kind'], more: Partial<Field> = {}): Field => ({ name, label, kind, start: '', help: '', required: false, ...more })

/** Elements to start from. Their CSS names `ws-own`, because the element can get any name. */
export const ELEMENT_STARTERS: Record<'empty' | 'card' | 'notice' | 'profile' | 'chapters', ElementContent> = {
  empty: { label: 'New element', about: '', fields: [], code: '[content]\n', css: '' },
  card: {
    label: 'Character card', about: 'Portrait and facts about a character, with room for text',
    fields: [
      field('name', 'Name', 'text', { required: true }),
      field('portrait', 'Portrait', 'image'),
      field('side', 'Side', 'choice', { options: ['Hero', 'Villain', 'Bystander'], start: 'Hero' }),
      field('color', 'Color', 'color', { start: 'teal' }),
      field('first-seen', 'First seen in', 'text'),
      field('link', 'Page about them', 'link', { help: 'The name of the page, such as tale:the-lighthouse' }),
    ],
    code: `::::infobox{title="[name]" image="[portrait]" color="[color]"}
**Side:** [side]

:::show{when="first-seen"}
**First seen in:** [first-seen]
:::

:::show{when="link"}
[More about [name]]([link])
:::
::::

[content]
`,
    css: '.ws-own .ws-infobox .ws-title { text-align: center }\n',
  },
  notice: {
    label: 'Notice', about: 'A box that points something out',
    fields: [field('title', 'Title', 'text', { start: 'Please note' }), field('color', 'Color', 'color', { start: 'orange' })],
    code: ':::box{title="[title]" color="[color]" border="thick"}\n[content]\n:::\n',
    css: '',
  },
  profile: {
    label: 'Profile', about: 'Who someone is, at the side of their page',
    fields: [
      field('name', 'Name', 'text', { required: true }), field('picture', 'Picture', 'image'), field('role', 'What they do here', 'text'),
      field('since', 'Here since', 'number', { help: 'A year' }), field('website', 'Website', 'link'),
    ],
    code: `::::infobox{title="[name]" image="[picture]"}
:::show{when="role"}
[role]
:::

:::show{when="since"}
Here since [since]
:::

:::show{when="website"}
[Website]([website])
:::
::::
`,
    css: '',
  },
  chapters: {
    label: 'Chapter links', about: 'Links to the chapters before and after this one',
    fields: [
      field('previous', 'Chapter before', 'link', { help: 'The name of the page. Leave this empty on the first chapter' }), field('contents', 'All chapters', 'link'), field('next', 'Chapter after', 'link'),
    ],
    code: `:::::columns
::::column
:::show{when="previous"}
[Previous chapter]([previous])
:::
::::

::::column
:::show{when="contents"}
[All chapters]([contents])
:::
::::

::::column
:::show{when="next"}
[Next chapter]([next])
:::
::::
:::::
`,
    css: '.ws-own .ws-column:nth-child(2) { text-align: center }\n.ws-own .ws-column:nth-child(3) { text-align: right }\n',
  },
}
export type ElementStarter = keyof typeof ELEMENT_STARTERS
