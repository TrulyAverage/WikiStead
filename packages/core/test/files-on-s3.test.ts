import { test } from 'vitest'
import { s3ForTests } from './s3.ts'

// Everything about images once more, with the files on an S3 service.
if (s3ForTests) {
  process.env.TEST_FILES = 's3'
  await import('./files.test.ts')
  await import('./removal.test.ts')
  await import('./waiting-images.test.ts')
} else test.skip('images on an S3 service, because TEST_S3_ENDPOINT is not set', () => {})
