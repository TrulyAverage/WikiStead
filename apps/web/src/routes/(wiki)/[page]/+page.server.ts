import { pagePath } from '#lib/page-path.ts'
import { readAddress, readPage } from '#lib/server/pages.ts'
import type { PageServerLoad } from './$types'

export const load: PageServerLoad = (event) => readPage(event, readAddress(event, pagePath))
