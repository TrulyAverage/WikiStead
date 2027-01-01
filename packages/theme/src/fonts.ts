export interface Font {
  label: string
  kind: 'sans' | 'serif' | 'display' | 'mono'
  /** What browsers use until the font is there, or for letters it does not have. */
  family: string
  /** The package it comes from and the style sheets of that package. Fonts of the reader's device have none. */
  source?: { name: string; sheets: string[] }
}

const SANS = 'system-ui, sans-serif'
const SERIF = "Georgia, 'Noto Serif', 'Liberation Serif', serif"
const MONO = "ui-monospace, 'Cascadia Mono', Menlo, Consolas, monospace"

const font = (label: string, kind: Font['kind'], name: string, fallback: string, sheets: string[] = ['wght.css', 'wght-italic.css']): Font =>
  ({ label, kind, family: `'WS ${label}', ${fallback}`, source: { name, sheets } })
const upright = ['wght.css']

/** The fonts a theme can use. A name that was released once must stay, because themes store it. */
export const FONTS = {
  system: { label: 'Font of the device', kind: 'sans', family: SANS },
  'system-serif': { label: 'Serif font of the device', kind: 'serif', family: SERIF },
  archivo: font('Archivo', 'sans', 'archivo', SANS, ['standard.css', 'standard-italic.css']),
  atkinson: font('Atkinson Hyperlegible', 'sans', 'atkinson-hyperlegible-next', SANS),
  commissioner: font('Commissioner', 'sans', 'commissioner', SANS, upright),
  recursive: font('Recursive', 'sans', 'recursive', SANS, upright),
  bricolage: font('Bricolage Grotesque', 'display', 'bricolage-grotesque', SANS, ['standard.css']),
  alegreya: font('Alegreya', 'serif', 'alegreya', SERIF),
  literata: font('Literata', 'serif', 'literata', SERIF),
  newsreader: font('Newsreader', 'serif', 'newsreader', SERIF),
  fraunces: font('Fraunces', 'display', 'fraunces', SERIF),
  podkova: font('Podkova', 'display', 'podkova', SERIF, upright),
  grenze: font('Grenze Gotisch', 'display', 'grenze-gotisch', SERIF, upright),
  handjet: font('Handjet', 'display', 'handjet', MONO, upright),
  sometype: font('Sometype Mono', 'mono', 'sometype-mono', MONO),
} satisfies Record<string, Font>

export type FontName = keyof typeof FONTS
