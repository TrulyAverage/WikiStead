import { type CompiledCss, compileCss, type CssRule } from '@wikistead/theme'

export type Question = { id: number; source: string }
export type Answer = { id: number; compiled: CompiledCss; rules: CssRule[] }

self.onmessage = ({ data: { id, source } }: MessageEvent<Question>) => {
  const rules: CssRule[] = []
  self.postMessage({ id, compiled: compileCss(source, 'draft', rules), rules } satisfies Answer)
}
self.postMessage('ready')
