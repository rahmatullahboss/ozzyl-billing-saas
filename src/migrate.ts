import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { config } from './config.js';

export async function migrate() {
  const client = new pg.Client({ connectionString: config.ownerUrl });
  await client.connect();
  try {
    const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname='ozzyl_app'");
    if (!role.rowCount) {
      // Local/bootstrap only. A production role should be provisioned separately.
      const escaped = config.appPassword.replaceAll("'", "''");
      await client.query("CREATE ROLE ozzyl_app LOGIN PASSWORD '" + escaped + "' NOSUPERUSER NOBYPASSRLS");
    }
    const sql = await readFile(new URL('../sql/001_init.sql', import.meta.url), 'utf8');
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('Schema migrated; financial tables use forced RLS');
  } catch(error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally { await client.end(); }
}
if (process.argv[1]?.endsWith('migrate.ts')) {
  migrate().catch((error) => { console.error(error); process.exitCode=1; });
}
