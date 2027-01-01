import type { S3Options, StoreOptions } from './file-store.ts'

type Env = Record<string, string | undefined>

/** Reads where files are kept. What is wrong with the settings is added to `problems`. */
export const readStore = (env: Env, problems: string[]): StoreOptions => (env.S3_BUCKET?.trim() ? readS3(env, problems) : readDisk(env, problems))

const required = (env: Env, name: string, problems: string[]): string => {
  const value = env[name]?.trim()
  if (!value) problems.push(`${name} is missing.`)
  return value ?? ''
}

export const readDisk = (env: Env, problems: string[]): StoreOptions => ({ kind: 'disk', folder: required(env, 'FILES_DIR', problems) })

export function readS3(env: Env, problems: string[]): S3Options {
  const address = required(env, 'S3_ENDPOINT', problems)
  const endpoint = URL.canParse(address) ? new URL(address) : null
  if (address && (!endpoint || !/^https?:$/.test(endpoint.protocol) || endpoint.search || endpoint.username)) {
    problems.push('S3_ENDPOINT must be an address without the bucket, such as https://s3.example.com.')
  }
  const prefix = env.S3_PREFIX?.trim() ?? ''
  if (!/^[\w./-]*$/.test(prefix) || prefix.startsWith('/')) problems.push('S3_PREFIX can have letters, digits and the characters - _ . / but cannot begin with a slash.')
  return {
    kind: 's3', endpoint: endpoint ?? new URL('https://invalid.invalid'), bucket: required(env, 'S3_BUCKET', problems), region: env.S3_REGION?.trim() || 'us-east-1',
    accessKey: required(env, 'S3_ACCESS_KEY', problems), secretKey: required(env, 'S3_SECRET_KEY', problems), prefix,
  }
}
