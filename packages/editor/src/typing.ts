import { closeHistory } from 'prosemirror-history'
import { InputRule, inputRules, wrappingInputRule } from 'prosemirror-inputrules'
import type { Schema } from 'prosemirror-model'
import { type Command, Plugin, TextSelection, type Transaction } from 'prosemirror-state'
import { convertBlocks, tooDeep } from './commands.ts'

/** Turns signs at the start of a paragraph into the elements they stand for in Markdown. Undo first brings back the signs. */
export function typing({ nodes }: Schema): Plugin[] {
  const rules = [
    new InputRule(/^(#{2,6})\s$/, (state, match, start, end) => {
      const level = match[1]!.length
      return convertBlocks(state.tr.delete(start, end), start, start, nodes.heading!, level === 2 ? {} : { level })
    }),
    wrappingInputRule(/^[-*]\s$/, nodes.list!, null, (_, list) => list.attrs.settings.ordered !== true),
    wrappingInputRule(/^1[.)]\s$/, nodes.list!, { settings: { ordered: true } }, (_, list) => list.attrs.settings.ordered === true),
    wrappingInputRule(/^>\s$/, nodes.quote!),
  ]
  for (const rule of rules as unknown as { handler: (state: Parameters<Command>[0], ...rest: unknown[]) => Transaction | null }[]) {
    const { handler } = rule
    rule.handler = (state, ...rest) => {
      if (state.selection.$from.parent.type !== nodes.paragraph) return null
      const tr = handler(state, ...rest)
      return tr && !tooDeep(tr) ? closeHistory(tr) : null
    }
  }

  // These two work without a space, so the last sign has to be in the text before it turns into something else.
  const divider: Command = (state, dispatch) => {
    const { $from } = state.selection
    const { tr } = state
    tr.replaceWith($from.before(), $from.after(), [nodes.divider!.create(), nodes.paragraph!.create()])
    dispatch?.(tr.setSelection(TextSelection.create(tr.doc, $from.before() + 2)))
    return true
  }
  const code: Command = (state, dispatch) => {
    const { $from } = state.selection
    const start = $from.start()
    dispatch?.(state.tr.delete(start, $from.end()).setBlockType(start, start, nodes.code!))
    return true
  }
  const whole = new Plugin({
    props: {
      handleTextInput(view, from, to, text) {
        const { $from } = view.state.selection
        const signs = $from.parent.textContent + text
        const command = signs === '---' ? divider : signs === '```' ? code : null
        if (!command || view.composing || from !== to || $from.parent.type !== nodes.paragraph || $from.parentOffset !== 2 || $from.parent.content.size !== 2) return false
        view.dispatch(view.state.tr.insertText(text))
        command(view.state, (tr) => view.dispatch(closeHistory(tr)))
        return true
      },
    },
  })
  return [inputRules({ rules }), whole]
}
