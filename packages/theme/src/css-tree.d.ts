/** The parts of css-tree without its dictionary of properties, which has no use here and is large. */
declare module 'css-tree/parser' {
  import type { parse } from 'css-tree'
  const parser: typeof parse
  export default parser
}
declare module 'css-tree/generator' {
  import type { generate } from 'css-tree'
  const generator: typeof generate
  export default generator
}
declare module 'css-tree/walker' {
  import type { walk } from 'css-tree'
  const walker: typeof walk
  export default walker
}
declare module 'css-tree/tokenizer' {
  export function tokenize(source: string, onToken: (type: number, start: number, end: number) => void): void
  export const tokenTypes: Record<'Function' | 'String' | 'BadString' | 'Url' | 'BadUrl' | 'CDO' | 'CDC' | 'LeftSquareBracket' | 'RightSquareBracket' | 'LeftParenthesis' | 'RightParenthesis' | 'LeftCurlyBracket' | 'RightCurlyBracket' | 'Comment', number>
}
