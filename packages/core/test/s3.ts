import { randomUUID } from 'node:crypto'
import { AwsClient } from 'aws4fetch'
import type { S3Options } from '../src/file-store.ts'

const address = process.env.TEST_S3_ENDPOINT
const BUCKET = 'wikistead-tests'

async function ask({ accessKey, secretKey, region, endpoint, bucket }: S3Options, method: string, query = ''): Promise<string> {
  const client = new AwsClient({ accessKeyId: accessKey, secretAccessKey: secretKey, service: 's3', region })
  const answer = await client.fetch(new URL(`${bucket}${query}`, endpoint).href, { method })
  const text = await answer.text()
  // Another test may have created the bucket already.
  if (!answer.ok && answer.status !== 409) throw new Error(`The service for tests answered ${answer.status} ${text}`)
  return text
}

/** How many files there are in an empty place made below. */
export const countStored = async (options: S3Options) =>
  (await ask(options, 'GET', `?list-type=2&prefix=${encodeURIComponent(options.prefix)}`)).match(/<Key>/g)?.length ?? 0

/** Finds an empty place on the service for tests. Null if there is no such service. */
export const s3ForTests = address ? async (): Promise<S3Options> => {
  const options: S3Options = { kind: 's3', endpoint: new URL(address), bucket: BUCKET, region: 'us-east-1', accessKey: 'wikistead', secretKey: 'wikistead', prefix: `${randomUUID()}/` }
  await ask(options, 'PUT')
  return options
} : null
