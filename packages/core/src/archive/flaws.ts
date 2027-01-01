import { Problem } from '../problem.ts'

/** Something in an archive that is not as it has to be. */
export class Flaw extends Error {
  /** The part it is about, such as `title`. */
  part?: string
  constructor(message: string, part?: string) {
    super(message)
    if (part) this.part = part
  }
}

/** Something that is larger than it may be. */
export class Oversize extends Error {}

export const MOST_FLAWS = 20
/** Long values are cut when they are repeated in a message. */
const shorten = (text: string) => (text.length > 300 ? `${text.slice(0, 300)}…` : text)

export const flawed = (flaws: string[]) => new Problem('archive-invalid', 'This archive cannot be restored, because something in it is wrong.', { details: { problems: flaws.map(shorten) } })

/** Turns what was found into something for people. Other errors stay as they are. */
export function explain(error: unknown): unknown {
  if (error instanceof Oversize) return new Problem('archive-too-large', error.message)
  return error instanceof Flaw ? flawed([error.message]) : error
}

/** Runs a check made for forms and says which part of the archive it is about. */
export function check<Value>(part: string, run: () => Value): Value {
  try {
    return run()
  } catch (error) {
    if (error instanceof Problem) throw new Flaw(error.message, error.field ?? part)
    throw error
  }
}
