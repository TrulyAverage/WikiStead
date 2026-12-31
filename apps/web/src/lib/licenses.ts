import type { License } from '@wikistead/core'

export const LICENSE_NAMES: Record<License, { name: string; url?: string; help: string }> = {
  'cc-by-sa-4.0': {
    name: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/',
    help: 'Others may reuse the text if they name the authors and share their version in the same way. Most wikis use this.',
  },
  'cc-by-4.0': { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', help: 'Others may reuse the text if they name the authors.' },
  'cc0-1.0': { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/', help: 'Anyone may do anything with the text, without naming the authors.' },
  'all-rights-reserved': { name: 'All rights reserved', help: 'Nobody may reuse the text without asking the authors.' },
}
