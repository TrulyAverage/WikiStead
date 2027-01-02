import type { EditorView } from 'prosemirror-view'
import { type Read, paste, readClipboard, readText, type Refusal, writeClipboard } from './paste.ts'
import { clearCells } from './tables.ts'

const REFUSED: Record<Refusal, string> = {
  large: 'This was not pasted, because the page would be too large.',
  deep: 'This was not pasted, because it would be nested too deeply here.',
}

export interface ClipboardOptions {
  /** Something the person should know, such as that an image was left out. */
  notice(text: string): void
  /** Someone pasted or dropped an image. */
  image?(file: File): void
}

/** Copies and pastes with all settings. Browsers alone would only keep what HTML knows. */
export function clipboard(options: ClipboardOptions) {
  /** Whether the keys for pasting without formatting were pressed last. */
  let plain = false

  const insert = (view: EditorView, data: DataTransfer, withoutFormatting: boolean): boolean => {
    const image = [...data.files].find(({ type }) => type.startsWith('image/'))
    const [html, text] = [data.getData('text/html'), data.getData('text/plain')]
    const { schema } = view.state
    let read: Read | null = null
    const code = view.state.selection.$from.parent.type.spec.code === true
    if (html && !withoutFormatting && !code) read = readClipboard(html, schema, location.origin)
    if (image && !text.trim() && (!read || read.slice.size === 0)) {
      options.image?.(image)
      return options.image !== undefined
    }
    if (!read && !text) return false
    const slice = read && (read.slice.size > 0 || !text) ? read.slice : readText(text, schema, code)
    let refused = ''
    const done = paste(slice, (why) => { refused = REFUSED[why] })(view.state, view.dispatch)
    if (refused) options.notice(refused)
    else if (read && slice === read.slice && (done || slice.size === 0)) {
      const { images, missing } = read
      const notices = missing.map((name) => `This wiki has no element called "${name}". Only what was in it was pasted.`)
      if (images > 0) notices.push(images === 1 ? '1 image was not pasted. Add it with Image.' : `${images} images were not pasted. Add them with Image.`)
      if (notices.length > 0) options.notice(notices.join(' '))
    }
    return true
  }
  const copy = (view: EditorView, event: ClipboardEvent): boolean => {
    if (view.state.selection.empty || !event.clipboardData) return false
    const { html, text } = writeClipboard(view.state.selection.content(), location.origin)
    event.preventDefault()
    event.clipboardData.clearData()
    event.clipboardData.setData('text/html', html)
    event.clipboardData.setData('text/plain', text)
    return true
  }

  return {
    keydown(event: KeyboardEvent): void {
      plain = event.shiftKey && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'v'
    },
    copy,
    cut(view: EditorView, event: ClipboardEvent): boolean {
      if (!copy(view, event)) return false
      if (!clearCells(view.state, view.dispatch)) view.dispatch(view.state.tr.deleteSelection().scrollIntoView())
      return true
    },
    paste(view: EditorView, event: ClipboardEvent): boolean {
      if (view.composing || !event.clipboardData) return false
      const done = insert(view, event.clipboardData, plain)
      plain = false
      if (done) event.preventDefault()
      return done
    },
    /** Takes what comes from outside of the page, at the selection. */
    drop: (view: EditorView, data: DataTransfer) => insert(view, data, false),
  }
}
