import type { ThemeValues } from './settings.ts'

/** Finished themes. Choosing one makes a copy that belongs to the wiki. */
export const STARTERS = {
  standard: { label: 'Standard', description: 'Plain and light. The look every new wiki has.', values: {} },
  harbour: {
    label: 'Harbour', description: 'A deep blue header over a pale page with strong lines. Suits handbooks and guides.',
    values: {
      ink: '#14283c', softInk: '#45596b', paper: '#ffffff', line: '#9fb4c4', link: '#0a558f', codePaper: '#e4edf3', backdrop: '#dbe6ee',
      bodyFont: 'archivo', headingFont: 'archivo', headingWeight: 780, headingWidth: 80, headingInk: '#0e3557',
      headerPaper: '#0e3557', headerInk: '#ffffff', headerSpace: 34, headerLine: false, nameSize: 44, showDescription: true,
      menuPlace: 'left', menuInk: '#0e3557', menuSpace: 24,
      pageSpace: 36, pageGap: 28, pageBorder: 2, pageBorderInk: '#0e3557',
      boxLine: 'side', infoLine: 'top', infoTitle: 'bar', tabStyle: 'filled', tableStyle: 'grid', quoteStyle: 'side', dividerStyle: 'thick',
    },
  },
  field: {
    label: 'Field notes', description: 'Green ink, wide spacing and no frames. Suits places, plants and animals.',
    values: {
      ink: '#1f3a2a', softInk: '#4a6353', paper: '#ffffff', line: '#a9c2ad', link: '#1b6b3c', missing: '#9a4a12', codePaper: '#ecf4ea', backdrop: '#ffffff',
      bodyFont: 'literata', bodySize: 18, bodyLeading: 175, headingFont: 'bricolage', headingWeight: 700, headingWidth: 88, headingScale: 115,
      headerSpace: 56, headerLine: false, nameFont: 'heading', nameSize: 60, showDescription: true,
      menuPlace: 'left', menuSpace: 28, pageWidth: 860, pageGap: 36,
      tint: 13, boxTitle: 'under', infoLine: 'thin', imageLine: 'thin', quoteStyle: 'large', dividerStyle: 'dotted', elementCorners: 2,
    },
  },
  night: {
    label: 'Night shift', description: 'Dark violet with soft light text. Suits fiction and horror.',
    values: {
      ink: '#dcd9ee', softInk: '#aca6cb', paper: '#1d1a33', line: '#4b4570', link: '#a9b8ff', missing: '#ff9f9a', codePaper: '#2a2647', backdrop: '#110f20',
      red: '#f58787', orange: '#eda266', yellow: '#d9c264', green: '#86c793', teal: '#69c1c4', blue: '#8cb0ee', purple: '#c09aef', pink: '#ec92c0', gray: '#a29dbb',
      bodyFont: 'newsreader', bodySize: 20, bodyLeading: 165, headingFont: 'newsreader', headingWeight: 380, headingScale: 130, headingInk: '#f4e9c9',
      headerSpace: 72, headerLine: false, nameFont: 'heading', nameSize: 64, namePlace: 'center', showDescription: true,
      menuPlace: 'top', menuSpace: 32, pageWidth: 820, pagePlace: 'center', pageSpace: 48, pageGap: 32,
      tint: 14, boxLine: 'thin', boxTitle: 'plain', infoTitle: 'center', infoLine: 'thin', quoteStyle: 'large', dividerStyle: 'short',
    },
  },
  terminal: {
    label: 'Terminal', description: 'Amber on dark green, in letters of equal width. Suits files, records and machines.',
    values: {
      ink: '#cfe0d2', softInk: '#9db5a3', paper: '#14211b', line: '#3f5c4b', link: '#ffc35c', missing: '#ff9b85', codePaper: '#1e3027', backdrop: '#14211b',
      red: '#f58c80', orange: '#f0a35c', yellow: '#e0c250', green: '#7fc98a', teal: '#63c5bb', blue: '#8ab6e8', purple: '#bfa3e8', pink: '#ea98bd', gray: '#9aada1',
      bodyFont: 'sometype', bodySize: 16, headingFont: 'sometype', headingInk: '#ffc35c', headingCase: 'upper', headingScale: 85, headingWeight: 600,
      headerSpace: 18, nameFont: 'heading', nameSize: 26, showDescription: true,
      menuPlace: 'left', menuSpace: 16, pageWidth: 1100, pageGap: 28,
      tint: 7, boxLine: 'thin', boxTitle: 'bar', infoLine: 'thin', infoTitle: 'bar', tabStyle: 'boxes', tableStyle: 'grid', quoteStyle: 'side', dividerStyle: 'dotted', imageLine: 'thin',
    },
  },
  storybook: {
    label: 'Storybook', description: 'Plum and gold with blackletter headings and round corners. Suits legends and games of adventure.',
    values: {
      ink: '#3a1740', softInk: '#6b4a70', paper: '#ffffff', line: '#cdb3d6', link: '#7a1f6e', missing: '#a8431a', codePaper: '#f3eaf7', backdrop: '#e3d0ec',
      bodyFont: 'alegreya', bodySize: 20, bodyLeading: 150, headingFont: 'grenze', headingWeight: 600, headingScale: 145, headingInk: '#5c1464',
      headerPaper: '#4a1152', headerInk: '#f6d98a', headerSpace: 48, headerLine: false, nameFont: 'heading', nameSize: 84, namePlace: 'center',
      menuPlace: 'top', menuPaper: '#f6d98a', menuInk: '#4a1152', menuSpace: 30,
      pageWidth: 900, pagePlace: 'center', pageSpace: 44, pageGap: 36, corners: 24, pageShadow: 'soft',
      tint: 12, elementCorners: 16, boxTitle: 'bar', infoTitle: 'bar', tabStyle: 'filled', tableStyle: 'stripes', dividerStyle: 'short',
    },
  },
  arcade: {
    label: 'Arcade', description: 'Loud blocks of color, thick lines and hard shadows. Suits video games.',
    values: {
      ink: '#1b1464', softInk: '#4a4488', paper: '#ffffff', line: '#1b1464', link: '#b0126a', missing: '#a83a00', codePaper: '#e6f7f2', backdrop: '#3fd0b0',
      bodyFont: 'commissioner', headingFont: 'handjet', headingWeight: 800, headingScale: 150, headingCase: 'upper', headingInk: '#1b1464',
      headerPaper: '#ffd23f', headerInk: '#1b1464', headerSpace: 30, nameFont: 'heading', nameSize: 88,
      menuPlace: 'top', menuPaper: '#1b1464', menuInk: '#ffffff', menuSpace: 28,
      pageWidth: 1080, pagePlace: 'center', pageSpace: 36, pageGap: 40, pageBorder: 5, pageBorderInk: '#1b1464', pageShadow: 'hard',
      tint: 20, boxLine: 'thick', boxTitle: 'bar', infoLine: 'thick', infoTitle: 'bar', tabStyle: 'boxes', tableStyle: 'grid', quoteStyle: 'large', imageLine: 'thick', dividerStyle: 'thick',
    },
  },
  clear: {
    label: 'Clear', description: 'The strongest contrast, large letters that are hard to confuse, and nothing extra.',
    values: {
      ink: '#000000', softInk: '#333333', paper: '#ffffff', line: '#595959', link: '#00339f', missing: '#8a0000', codePaper: '#f0f0f0', backdrop: '#ffffff',
      bodyFont: 'atkinson', bodySize: 21, bodyLeading: 170, headingFont: 'atkinson', headingWeight: 800,
      headerSpace: 24, nameFont: 'heading', nameSize: 40, menuPlace: 'top', menuSpace: 32, pageWidth: 920,
      tint: 5, boxLine: 'thin', infoLine: 'thin', tabStyle: 'boxes', tableStyle: 'grid', quoteStyle: 'side', dividerStyle: 'thick',
    },
  },
} satisfies Record<string, { label: string; description: string; values: ThemeValues }>

export type StarterName = keyof typeof STARTERS
