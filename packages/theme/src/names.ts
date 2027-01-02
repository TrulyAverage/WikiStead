import { settingsSet } from './fills.ts'
import { themeSettings } from './settings.ts'

/** Names that mean the same in every version of WikiStead, so that CSS can use them. */
export interface ThemeName {
  names: string[]
  about: string
}

const color = (name: string) => `ws-color-${name}`
const COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray']

/** Classes, by the part of a wiki that they belong to. */
export const CLASSES: { title: string; classes: ThemeName[] }[] = [
  { title: 'Around the page', classes: [
    { names: ['ws-area'], about: 'Everything between the bar at the top and the footer' },
    { names: ['ws-layout'], about: 'The grid that holds the header, the menu and the page' },
    { names: ['ws-header'], about: 'The part with the name of the wiki' },
    { names: ['ws-name'], about: 'The name, which is a link to the home page' },
    { names: ['ws-logo'], about: 'The logo in front of the name' },
    { names: ['ws-description'], about: 'The description of the wiki below its name' },
    { names: ['ws-menu'], about: 'The menu of the wiki' },
    { names: ['ws-fold'], about: 'What opens the menu on phones' },
    { names: ['ws-links'], about: 'The list of links in the menu' },
    { names: ['ws-group'], about: 'A menu entry that opens a list of more links' },
    { names: ['ws-sheet'], about: 'The surface with the title, the page and the links below it' },
    { names: ['ws-about'], about: 'The description of the wiki on its home page' },
  ] },
  { title: 'Text', classes: [
    { names: ['ws-page'], about: 'What people wrote, without the title' },
    { names: ['ws-missing'], about: 'A link to a page that does not exist yet' },
    { names: ['ws-code'], about: 'A block of code' },
    { names: ['ws-table'], about: 'The box around a table, which scrolls if the table is too wide' },
    { names: ['ws-cell-center', 'ws-cell-right'], about: 'Cells of a table whose text is centered or on the right' },
    { names: ['ws-toc'], about: 'The table of contents' },
    { names: ['ws-note'], about: 'The number of a footnote in the text' },
    { names: ['ws-notes'], about: 'The footnotes at the end of the page' },
  ] },
  { title: 'Elements', classes: [
    { names: ['ws-box'], about: 'A box' },
    { names: ['ws-infobox'], about: 'An info box' },
    { names: ['ws-title'], about: 'The title of a box, an info box or a tab' },
    { names: ['ws-collapsible'], about: 'A part that people can open and close' },
    { names: ['ws-columns', 'ws-column'], about: 'Columns, and one of them' },
    { names: ['ws-tabs', 'ws-tab'], about: 'Tabs, and what one of them shows' },
    { names: ['ws-tablist'], about: 'The row of buttons above the tabs. It is only there once scripts run' },
    { names: ['ws-gallery'], about: 'A gallery' },
    { names: ['ws-image'], about: 'An image with its caption' },
    { names: ['ws-own'], about: 'An element that this wiki made. Each one also has a class with its name, such as ws-own-character-card' },
    { names: ['ws-notice'], about: 'The note in place of an element that cannot be shown' },
    { names: ['ws-missing-file'], about: 'The note in place of an image that does not exist' },
  ] },
  { title: 'What authors chose for an element', classes: [
    { names: ['ws-tinted'], about: 'It has a color, from the list or of its own' },
    { names: COLORS.map(color), about: 'Its color from the list' },
    { names: ['ws-spacing-none', 'ws-spacing-small', 'ws-spacing-medium', 'ws-spacing-large'], about: 'Its space inside' },
    { names: ['ws-border-thin', 'ws-border-thick'], about: 'Its line' },
    { names: ['ws-align-left', 'ws-align-center', 'ws-align-right'], about: 'Where it stands' },
    { names: ['ws-phone-stack', 'ws-phone-shrink', 'ws-phone-hide'], about: 'What phones do with it: full width, the same width as elsewhere, or not at all' },
  ] },
]

/** Classes that are there for WikiStead itself. They can change, or mean something else, in any version. */
const INTERNAL = /^ws-(frame|stage|canvas|styled|natural|fixed|hidden|css|in-.+|v\d+)$/
const OWN = /^ws-own-[a-z][a-z0-9-]*$/
const stable = new Set(CLASSES.flatMap(({ classes }) => classes.flatMap(({ names }) => names)))

/** Whether CSS can rely on a class. Null if no element has it. */
export const isStable = (name: string): boolean | null => (stable.has(name) || OWN.test(name) ? true : INTERNAL.test(name) ? false : null)

const filledBy = (property: string) => settingsSet(property).map((setting) => `“${themeSettings[setting]!.label}”`).join(' and ')
const OF_SETTINGS = [
  'ink', 'soft-ink', 'paper', 'line', 'link', 'missing', 'code-paper', ...COLORS.map((name) => `color-${name}`), 'body-font', 'body-size', 'body-leading',
  'heading-font', 'heading-ink', 'heading-scale', 'heading-weight', 'heading-stretch', 'heading-case', 'heading-caps', 'backdrop', 'header-paper', 'header-ink', 'header-space', 'header-height', 'header-line',
  'name-size', 'name-place', 'description', 'logo-size', 'menu-paper', 'menu-ink', 'menu-space', 'page-width', 'page-space', 'page-gap', 'page-place', 'page-corners', 'page-border', 'page-border-ink', 'page-shadow', 'tint', 'corners',
]

const ofSetting = (name: string) => `The setting ${filledBy(`--ws-${name}`)}`

/** Custom properties. Many are empty while their setting has its usual value. */
export const CUSTOM_PROPERTIES: ThemeName[] = [
  { names: ['--ws-accent'], about: 'The color of an element, which its background, line and title use' },
  { names: ['--ws-gap'], about: 'The space inside an element, and between columns or images' },
  // One setting can fill several.
  ...[...new Set(OF_SETTINGS.map(ofSetting))].map((about) => ({ names: OF_SETTINGS.filter((name) => ofSetting(name) === about).map((name) => `--ws-${name}`), about })),
]
const properties = new Set(CUSTOM_PROPERTIES.flatMap(({ names }) => names))
/** Whether CSS can rely on a custom property. Those of other people are theirs. */
export const isStableProperty = (name: string): boolean => !name.startsWith('--ws-') || properties.has(name)

/** CSS to start from. */
export const EXAMPLES: { title: string; about: string; css: string }[] = [
  {
    title: 'A round info box', about: 'The corners also cut off the image at the top.',
    css: '.ws-infobox {\n  border-radius: 24px;\n  overflow: hidden;\n}',
  },
  {
    title: 'A menu that stays in view', about: 'The menu sticks to the top of the window while people scroll. The last rule keeps it from covering what they reach with the keyboard.',
    css: '.ws-layout {\n  display: flex;\n  flex-direction: column;\n}\n.ws-menu {\n  position: sticky;\n  top: 0;\n  z-index: 1;\n  background: var(--ws-menu-paper, var(--ws-paper));\n}\n.ws-sheet {\n  align-self: var(--ws-page-place, start);\n}\n.ws-page :is(a, button, summary, h2, h3) {\n  scroll-margin-top: 5rem;\n}',
  },
  {
    title: 'Another layout for phones', about: 'The name is in the middle, and the page starts higher up. The condition is about the width of the wiki, so it counts in a narrow preview as well.',
    css: '@container ws-area (max-width: 600px) {\n  .ws-header {\n    align-items: center;\n    text-align: center;\n  }\n  .ws-sheet {\n    margin-top: 1rem;\n  }\n}',
  },
  {
    title: 'A picture in front of headings', about: 'Write the name of an image in your wiki in place of star.png.',
    css: '.ws-page h2::before {\n  content: "";\n  display: inline-block;\n  width: 1em;\n  height: 1em;\n  margin-right: 0.4em;\n  background: url("star.png") center / contain no-repeat;\n}',
  },
  {
    title: 'Only boxes without a color of their own', about: 'Boxes for which an author chose a color keep it.',
    css: '.ws-box:not(.ws-tinted) {\n  --ws-accent: var(--ws-link);\n}',
  },
]
