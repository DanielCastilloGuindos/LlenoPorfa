import { describe, expect, it } from 'bun:test';
import { createClient } from '@libsql/client';
import { unlink } from 'node:fs/promises';
import { initDatabase } from '../src/infrastructure/database/client';

describe('database migrations', () => {
  it('applies migrations once and keeps them idempotent', async () => {
    const dbPath = `/tmp/opencode/llenoporfa-migrations-${Date.now()}-${Math.random().toString(36).slice(2)}.db`;
    const client = createClient({ url: `file:${dbPath}` });

    try {
      await initDatabase(client);
      await initDatabase(client);

      const columns = await client.execute('PRAGMA table_info(station_daily_prices)');
      const migrations = await client.execute('SELECT id FROM schema_migrations');

      expect(columns.rows.some((row) => row.name === 'source_date')).toBe(true);
      expect(migrations.rows).toEqual([{ id: '001_add_station_price_source_date' }]);
    } finally {
      client.close();
      await unlink(dbPath).catch(() => {});
    }
  });
});
