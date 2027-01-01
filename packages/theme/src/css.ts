import { BAR, mix } from './colors.ts'
import { FONTS, type FontName } from './fonts.ts'
import { allValues, themeSettings, type ThemeValues } from './settings.ts'

type Write = (value: never) => Record<string, string>
const px = (value: number) => ({ text: `${value / 16}rem`, line: `${value}px` })
const one = (property: string, write: (value: never) => string = String): Write => (value) => ({ [property]: write(value) })
const size = (property: string) => one(property, (value: number) => px(value).text)
const width = (property: string) => one(property, (value: number) => px(value).line)
const percent = (property: string) => one(property, (value: number) => `${value}%`)
const share = (property: string) => one(property, (value: number) => String(value / 100))
const family = (property: string) => one(property, (value: FontName) => FONTS[value].family)
/** Screens that belong to the wiki but are not pages take their colors from the second property. */
const both = (first: string, second: string): Write => (value) => ({ [first]: value, [second]: value })

/** The custom properties each setting fills. `area.css` and the style sheet of pages use them. */
export const PROPERTIES: Record<string, Write> = {
  ink: both('--ws-ink', '--ink'),
  softInk: both('--ws-soft-ink', '--faint'),
  paper: both('--ws-paper', '--paper'),
  line: both('--ws-line', '--line'),
  link: one('--ws-link'),
  missing: both('--ws-missing', '--red'),
  codePaper: one('--ws-code-paper'),
  ...Object.fromEntries(['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'].map((name) => [name, one(`--ws-color-${name}`)])),
  bodyFont: family('--ws-body-font'),
  bodySize: size('--ws-body-size'),
  bodyLeading: share('--ws-body-leading'),
  headingFont: family('--ws-heading-font'),
  headingInk: one('--ws-heading-ink'),
  headingScale: share('--ws-heading-scale'),
  headingWeight: one('--ws-heading-weight'),
  headingWidth: percent('--ws-heading-stretch'),
  backdrop: one('--ws-backdrop'),
  headerPaper: one('--ws-header-paper'),
  headerInk: one('--ws-header-ink'),
  headerSpace: size('--ws-header-space'),
  headerLine: one('--ws-header-line', (value: boolean) => (value ? '2px' : '0px')),
  nameSize: size('--ws-name-size'),
  showDescription: (value: boolean) => ({ '--ws-description': value ? 'block' : 'none', '--ws-home-description': value ? 'none' : 'block' }),
  menuPaper: one('--ws-menu-paper'),
  menuInk: one('--ws-menu-ink'),
  menuSpace: size('--ws-menu-space'),
  pageWidth: size('--ws-page-width'),
  pageSpace: size('--ws-page-space'),
  pageGap: size('--ws-page-gap'),
  corners: width('--ws-page-corners'),
  pageBorder: width('--ws-page-border'),
  pageBorderInk: one('--ws-page-border-ink'),
  bannerHeight: size('--ws-header-height'),
  tint: percent('--ws-tint'),
  elementCorners: width('--ws-corners'),
}

const OWN_LINE = ':not(.ws-border-thin, .ws-border-thick)'
const BAR_COLOR = `color-mix(in srgb, var(--ws-accent) ${BAR}%, var(--ws-paper))`
/** Titles are paragraphs, which are kept short enough to read. Their bars and lines are not. */
const barAbove = (gap: string) => `max-width: none; margin: calc(-1 * ${gap}) calc(-1 * ${gap}) ${gap}; padding: 0.4rem max(0.75rem, ${gap}); background: ${BAR_COLOR}; border-radius: var(--ws-corners, 0px) var(--ws-corners, 0px) 0 0`

/** What a chosen option adds: declarations for the area itself, or rules for what is in it. */
export const OPTIONS: Record<string, Record<string, Record<string, string>>> = {
  headingCase: { upper: { '': '--ws-heading-case: uppercase' }, small: { '': '--ws-heading-caps: small-caps' } },
  nameFont: { heading: { '.ws-name': 'font-family: var(--ws-heading-font, var(--ws-body-font, inherit)); font-weight: var(--ws-heading-weight, 750); font-stretch: var(--ws-heading-stretch, 88%); font-style: normal; text-transform: var(--ws-heading-case, none); font-variant-caps: var(--ws-heading-caps, normal)' } },
  namePlace: { center: { '': '--ws-name-place: center' } },
  menuPlace: {
    top: { '.ws-layout': "grid-template: 'header' auto 'menu' auto 'page' 1fr / minmax(0, 1fr)", '.ws-links': 'justify-content: var(--ws-name-place, flex-start)' },
    left: { '.ws-layout': "grid-template: 'header' auto 'menu' auto 'page' 1fr / minmax(0, 1fr)" },
    hidden: { '.ws-layout': "grid-template: 'header' auto 'page' 1fr / minmax(0, 1fr)", '.ws-menu': 'display: none' },
  },
  pagePlace: { center: { '': '--ws-page-place: center' } },
  pageShadow: { soft: { '': '--ws-page-shadow: 0 4px 28px rgb(0 0 0 / 22%)' }, hard: { '': '--ws-page-shadow: 8px 8px 0 var(--ws-page-border-ink, var(--ws-line))' } },
  boxFill: { none: { '.ws-box': 'background: none' } },
  infoFill: { none: { '.ws-infobox': 'background: none' } },
  boxLine: {
    thin: { [`.ws-box${OWN_LINE}`]: 'border: 1px solid var(--ws-accent)' },
    thick: { [`.ws-box${OWN_LINE}`]: 'border: 4px solid var(--ws-accent)' },
    side: { [`.ws-box${OWN_LINE}`]: 'border-left: 6px solid var(--ws-accent)' },
  },
  boxTitle: {
    bar: { '.ws-box > .ws-title': barAbove('var(--ws-gap)') },
    under: { '.ws-box > .ws-title': 'max-width: none; padding-bottom: 0.35rem; border-bottom: 1px solid var(--ws-accent)' },
  },
  infoLine: {
    thin: { [`.ws-infobox${OWN_LINE}`]: 'border: 1px solid var(--ws-accent)' },
    thick: { [`.ws-infobox${OWN_LINE}`]: 'border: 4px solid var(--ws-accent)' },
    top: { [`.ws-infobox${OWN_LINE}`]: 'border-top: 8px solid var(--ws-accent)' },
  },
  infoTitle: { bar: { '.ws-infobox > .ws-title': barAbove('var(--ws-gap)') }, center: { '.ws-infobox > .ws-title': 'text-align: center' } },
  tabStyle: {
    boxes: {
      '.ws-tablist button': 'border: 1px solid transparent; border-bottom-width: 1px',
      ".ws-tablist button:is([aria-selected='true'], [aria-pressed='true'])": 'border-color: var(--ws-line) var(--ws-line) var(--ws-paper); border-radius: var(--ws-corners, 0px) var(--ws-corners, 0px) 0 0',
    },
    filled: {
      ".ws-tablist button:is([aria-selected='true'], [aria-pressed='true'])": `background: ${BAR_COLOR}; border-radius: var(--ws-corners, 0px) var(--ws-corners, 0px) 0 0`,
    },
  },
  quoteStyle: {
    side: { '.ws-page blockquote': 'padding-inline: 1.25rem 0; border-left: 4px solid var(--ws-line)' },
    large: { '.ws-page blockquote': 'font-family: var(--ws-heading-font, inherit); font-size: 1.25em; line-height: 1.45' },
  },
  tableStyle: {
    grid: { '.ws-page :is(th, td):nth-child(n)': 'padding: 0.4rem 0.75rem; border: 1px solid var(--ws-line)', '.ws-page th:nth-child(n)': 'border-bottom: 2px solid var(--ws-ink)' },
    stripes: { '.ws-page :is(th, td):nth-child(n)': 'padding: 0.4rem 0.75rem; border-bottom-color: transparent', '.ws-page th:nth-child(n)': 'border-bottom-color: var(--ws-ink)', '.ws-page tr:nth-child(even)': 'background: var(--ws-code-paper)' },
  },
  tableHead: { tinted: { '.ws-page :is(th, td):nth-child(n)': 'padding: 0.4rem 0.75rem', '.ws-page thead th': 'background: var(--ws-code-paper)' } },
  imageLine: {
    thin: { [`.ws-image${OWN_LINE} > img`]: 'border: 1px solid var(--ws-line)' },
    thick: { [`.ws-image${OWN_LINE} > img`]: 'border: 6px solid var(--ws-line)' },
  },
  dividerStyle: {
    thick: { '.ws-page hr': 'border-top-width: 4px' },
    dotted: { '.ws-page hr': 'border-top: 5px dotted var(--ws-line)' },
    short: { '.ws-page hr': 'width: 7rem; margin-inline: auto; border-top-width: 3px' },
  },
}

/** Where the menu stands depends on the width of the area, so these rules come inside a query. */
const WIDE: Record<string, Record<string, string>> = {
  left: {
    '.ws-layout': "grid-template: 'header header' auto 'menu page' 1fr / minmax(11rem, 15rem) minmax(0, 1fr)",
    '.ws-menu': 'align-content: start; padding-block: var(--ws-page-gap, 2.5rem); border-bottom: 0',
    '.ws-menu .ws-links': 'flex-direction: column; align-items: stretch; gap: calc(var(--ws-menu-space, 1.25rem) / 2)',
    '.ws-menu .ws-group > ul': 'position: static; width: auto; max-height: none; padding: 0.35rem 0 0 1rem; border: 0; background: none; color: inherit',
  },
}

export const address = (name: string) => `url("/-/theme/image/${encodeURIComponent(name)}")`
const FILLS: Record<string, string> = { tile: '0 0 repeat', cover: 'center / cover no-repeat fixed', once: 'top center no-repeat' }
const SURFACE = 'padding: 0.3em 0.6em'

/** What images add, for the area itself, for what is in it, and for what is in it where the menu stands beside the name. */
function imageRules(values: ThemeValues): { area: string[]; rules: [string, string][]; wide: [string, string][] } {
  const all = allValues(values) as Record<string, string>
  const area: string[] = []
  const rules: [string, string][] = []
  const wide: [string, string][] = []
  if (all.backdropImage) {
    area.push(`--ws-backdrop-image: ${address(all.backdropImage)} ${FILLS[all.backdropRepeat!]}`)
    area.push(`--ws-menu-paper: ${all.menuSurface ? all.menuPaper : 'transparent'}`)
    // A banner lies between this image and the name.
    if (!all.bannerImage) area.push(`--ws-header-paper: ${all.headerSurface ? all.headerPaper : 'transparent'}`)
  }
  if (all.bannerImage) {
    // The first row has only the name in it, or the name and the menu beside it.
    rules.push(['.ws-layout::before', `content: ''; grid-area: 1 / 1 / 2 / -1; background: ${all.headerPaper} ${address(all.bannerImage)} ${all.bannerPlace} / cover no-repeat`])
    rules.push(['.ws-header', 'background: none'])
    if (all.headerSurface) rules.push(['.ws-header > :is(.ws-name, .ws-description)', `background: ${all.headerPaper}; ${SURFACE}`])
    if (all.menuPlace === 'beside') {
      wide.push(['.ws-menu', 'background: none'])
      if (all.menuSurface) wide.push(['.ws-menu > .ws-fold', `justify-self: start; background: ${all.menuPaper}; ${SURFACE}`])
    }
  }
  if (all.logo) {
    area.push(`--ws-logo-size: ${px(Number(all.logoSize)).text}`)
    // Beside the name, the logo gets at most half of the space.
    if (all.logoPlace !== 'beside') area.push('--ws-logo-width: 100%')
    if (all.logoPlace === 'above') area.push('--ws-logo-place: column')
  }
  return { area, rules, wide }
}

/**
 * The CSS of a theme, which only contains what differs from the look without one. `values` must be checked. With the
 * class of a sample it counts for that sample only, so that several themes can be shown next to each other.
 */
export function themeCss(values: ThemeValues, sample?: string): string {
  const root = sample ? `.ws-area.${sample}` : '.ws-area'
  const area: string[] = []
  const rules: string[] = []
  for (const [name, setting] of Object.entries(themeSettings)) {
    const value = values[name]
    if (value === undefined || value === setting.default) continue
    for (const [property, text] of Object.entries(PROPERTIES[name]?.(value as never) ?? {})) area.push(`${property}: ${text}`)
    for (const [selector, declarations] of Object.entries(OPTIONS[name]?.[String(value)] ?? {})) {
      if (selector) rules.push(`${root}.ws-area ${selector} { ${declarations} }`)
      else area.push(declarations)
    }
  }
  if (values.ink !== undefined || values.paper !== undefined) {
    // Notices and comparisons have colored backgrounds, which have to suit the text on them.
    const all = allValues(values) as Record<string, string>
    for (const [property, name] of Object.entries({ '--pink': 'red', '--yellow': 'yellow', '--green': 'green', '--blue': 'blue', '--river': 'teal' })) area.push(`${property}: ${mix(all[name]!, all.paper!, BAR)}`)
  }
  const images = imageRules(values)
  area.push(...images.area)
  for (const [selector, declarations] of images.rules) rules.push(`${root}.ws-area ${selector} { ${declarations} }`)
  const wide = [...Object.entries(WIDE[String(values.menuPlace)] ?? {}), ...images.wide]
  if (wide.length > 0) rules.push(`@container ws-area (min-width: 800px) {\n${wide.map(([selector, declarations]) => `${root}.ws-area ${selector} { ${declarations} }`).join('\n')}\n}`)
  return [...(area.length > 0 ? [`${root} { ${area.join('; ')}; }`] : []), ...rules].map((rule) => `${rule}\n`).join('')
}
