import type { Client, Row } from '@libsql/core/api';
import type { SyncLog, SyncLogRepository } from '@llenoporfa/common';
import { getDbClient } from './client.js';

export class LibSqlSyncLogRepository implements SyncLogRepository {
  constructor(private readonly client: Client = getDbClient()) {}

  async save(log: SyncLog): Promise<void> {
    await this.client.execute({
      sql: `
        INSERT INTO sync_logs (
          id, sync_type, status, total_processed, total_upserted,
          duration_ms, error_message, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        log.id,
        log.syncType,
        log.status,
        log.totalProcessed,
        log.totalUpserted,
        log.durationMs,
        log.errorMessage ?? null,
        log.createdAt,
      ],
    });
  }

  async findRecent(limit = 20): Promise<SyncLog[]> {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)));
    const result = await this.client.execute({
      sql: `
        SELECT id, sync_type, status, total_processed, total_upserted,
               duration_ms, error_message, created_at
        FROM sync_logs
        ORDER BY created_at DESC
        LIMIT ?
      `,
      args: [safeLimit],
    });

    return result.rows.map((row: Row) => ({
      id: String(row.id),
      syncType: String(row.sync_type),
      status: row.status === 'success' ? 'success' : 'failed',
      totalProcessed: Number(row.total_processed),
      totalUpserted: Number(row.total_upserted),
      durationMs: Number(row.duration_ms),
      errorMessage: row.error_message === null || row.error_message === undefined ? null : String(row.error_message),
      createdAt: Number(row.created_at),
    }));
  }
}
