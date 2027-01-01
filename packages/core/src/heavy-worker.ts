import { parentPort } from 'node:worker_threads'
import { coreRegistry } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'
import { compileCss } from '@wikistead/theme'
import { compareContents, compareLines } from './compare.ts'
import { mergeContents } from './merge.ts'

export const TASKS = {
  parse: (markup: string) => parseMarkup(markup, coreRegistry),
  merge: mergeContents,
  compare: compareContents,
  css: compileCss,
  lines: compareLines,
}

parentPort?.on('message', ({ task, input }: { task: keyof typeof TASKS; input: unknown[] }) => {
  parentPort!.postMessage((TASKS[task] as (...input: unknown[]) => unknown)(...input))
})
parentPort?.postMessage('ready')
