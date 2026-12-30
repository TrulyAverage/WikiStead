/** Something a person can understand and act on. Any other error is a defect. */
export class Problem extends Error {
  override name = 'Problem'
  /** Stable name for code and tests. */
  code: string
  /** The form field to show the message beside. */
  field?: string
  details: Record<string, unknown>

  constructor(code: string, message: string, more: { field?: string; details?: Record<string, unknown> } = {}) {
    super(message)
    this.code = code
    if (more.field) this.field = more.field
    this.details = more.details ?? {}
  }
}

export const invalid = (field: string, message: string) => new Problem('invalid', message, { field })

/** The name of the constraint that made a query fail, if that is why it failed. */
export function violatedConstraint(error: unknown): string | null {
  const cause = error instanceof Error ? (error.cause ?? error) : null
  return cause && typeof cause === 'object' && 'constraint_name' in cause ? String(cause.constraint_name) : null
}

/** Describes an error for the log. Values sent to the database are left out, because they can be personal. */
export function describe(error: unknown): string {
  if (!(error instanceof Error)) return String(error)
  if ('query' in error && error.cause instanceof Error) {
    const { code, constraint_name: constraint } = error.cause as { code?: string; constraint_name?: string }
    const where = error.stack?.split('\n').filter((line) => line.startsWith('    at ')).join('\n') ?? ''
    return `Query failed: ${error.query}\n${code ?? ''} ${constraint ?? ''} ${error.cause.message}\n${where}`
  }
  return error.stack ?? error.message
}
