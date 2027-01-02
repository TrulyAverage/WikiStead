import base from '@wikistead/render/base.css?raw'
import { type CompiledCss, compileCss, type ControlUse, type CssRule, readUses } from '@wikistead/theme'
import area from '@wikistead/theme/area.css?raw'

export type Question = { id: number; source: string }
export type Answer = { id: number; compiled: CompiledCss; rules: CssRule[]; uses: ControlUse[] }

const uses = readUses([area, base])

self.onmessage = ({ data: { id, source } }: MessageEvent<Question>) => {
  const rules: CssRule[] = []
  self.postMessage({ id, compiled: compileCss(source, { frame: 'draft' }, rules), rules, uses } satisfies Answer)
}
self.postMessage('ready')
