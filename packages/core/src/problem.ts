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
