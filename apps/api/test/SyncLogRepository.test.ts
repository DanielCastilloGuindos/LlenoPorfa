import { describe, expect, it } from 'bun:test';
import { createClient } from '@libsql/client';
import { unlink } from 'node:fs/promises';
import { initDatabase } from '../src/infrastructure/database/client';
import { LibSqlSyncLogRepository } from '../src/infrastructure/database/LibSqlSyncLogRepository';

describe('LibSqlSyncLogRepository', () => {
  it('stores logs and returns the newest entries first', async () => {
    const dbPath = `/tmp/opencode/llenoporfa-sync-logs-${Date.now()}-${Math.random().toString(36).slice(2)}.db`;
    const client = createClient({ url: `file:${dbPath}` });
    const repository = new LibSqlSyncLogRepository(client);

    try {
      await initDatabase(client);
      await repository.save({
        id: 'sync_old',
        syncType: 'gas',
        status: 'success',
        totalProcessed: 10,
        totalUpserted: 10,
        durationMs: 120,
        createdAt: 1000,
      });
      await repository.save({
        id: 'sync_new',
        syncType: 'gas',
        status: 'failed',
        totalProcessed: 0,
        totalUpserted: 0,
        durationMs: 80,
        errorMessage: 'upstream unavailable',
        createdAt: 2000,
      });

      const recent = await repository.findRecent(1);
      expect(recent).toEqual([
        {
          id: 'sync_new',
          syncType: 'gas',
          status: 'failed',
          totalProcessed: 0,
          totalUpserted: 0,
          durationMs: 80,
          errorMessage: 'upstream unavailable',
          createdAt: 2000,
        },
      ]);
    } finally {
      client.close();
      await unlink(dbPath).catch(() => {});
    }
  });
});
