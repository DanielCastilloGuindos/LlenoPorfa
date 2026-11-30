import type { SyncLog } from '../entities/sync.js';

export interface SyncLogRepository {
  save(log: SyncLog): Promise<void>;
  findRecent(limit?: number): Promise<SyncLog[]>;
}
