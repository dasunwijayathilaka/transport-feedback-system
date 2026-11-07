import { runMigrations } from '../db/migrate';
import { pool } from '../db/pool';

/**
 * Recreates the test database schema before the suite and applies migrations.
 * Runs against TEST_DATABASE_URL only (enforced by config.ts).
 */
export default async function globalSetup(): Promise<void> {
  const client = await pool.connect();
  try {
    const identity = await client.query(
      'SELECT current_database() AS db, current_user AS role'
    );
    if (
      identity.rows.length !== 1 ||
      identity.rows[0].db !== 'transport_feedback_test' ||
      identity.rows[0].role !== 'transport_feedback_test'
    ) {
      throw new Error('Test database identity mismatch: reset blocked');
    }
    await client.query('DROP SCHEMA public CASCADE');
    await client.query('CREATE SCHEMA public');
  } finally {
    client.release();
  }
  await runMigrations();
  await pool.end();
}
