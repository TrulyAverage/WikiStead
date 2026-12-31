export { createSchema } from './schema.ts'
export { fromEditor, type FromEditor, toEditor } from './convert.ts'
export * from './commands.ts'
export { keepShape } from './shape.ts'
export { canLink, type Heading, headingsOf, linkAt, type LinkRange, removeLink, setLink } from './links.ts'
/** Removes a selected footnote. */
export { deleteSelection as removeInline } from 'prosemirror-commands'
export { KEYS } from './keys.ts'
export {
  addColumn, addRow, type Align, alignColumn, clearCells, moveColumn, moveRow, nextRow, type PlaceInTable, placeInTable, removeColumn, removeRow, stepCell, stepRow,
} from './tables.ts'
