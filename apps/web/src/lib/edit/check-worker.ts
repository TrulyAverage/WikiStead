import { coreRegistry } from '@wikistead/document'
import { parseMarkup } from '@wikistead/markup'

self.onmessage = ({ data }: MessageEvent<{ id: number; text: string }>) => {
  const result = parseMarkup(data.text, coreRegistry)
  self.postMessage({ id: data.id, problems: result.ok ? [] : result.problems.slice(0, 50) })
}
