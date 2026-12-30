export class UnsupportedVersionError extends Error {
  constructor(version: unknown) {
    super(`This page uses format version ${JSON.stringify(version) ?? 'none'}, which this installation cannot read.`)
    this.name = 'UnsupportedVersionError'
  }
}

/** Brings a stored page to the current format. Call this before validating. */
export function upgradeDocument(input: unknown): unknown {
  const version = typeof input === 'object' && input !== null ? (input as { version?: unknown }).version : undefined
  if (version !== 1) throw new UnsupportedVersionError(version)
  return input
}
