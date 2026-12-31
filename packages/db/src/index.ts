import { join } from 'node:path'
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js'
import { migrate as runMigrations } from 'drizzle-orm/postgres-js/migrator'
import postgres from 'postgres'
import * as schema from './schema.ts'

export { schema }
export type { WaitingFile } from './schema.ts'

export type Database = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql }
/** What a query needs: the database itself, or a transaction on it. */
export type Queries = Pick<Database, 'select' | 'selectDistinct' | 'insert' | 'update' | 'delete' | 'execute'>

export function connect(url: string, options: { max?: number } = {}): Database {
  const client = postgres(url, { max: options.max ?? 10, onnotice: () => {} })
  return drizzle(client, { schema, casing: 'snake_case' })
}

/** Brings the database up to date. Safe to run every time the server starts. */
export async function migrate(db: Database, folder = join(import.meta.dirname, '../migrations')): Promise<void> {
  await runMigrations(db, { migrationsFolder: folder })
}
