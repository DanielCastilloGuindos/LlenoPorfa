export type SyncLogStatus = 'success' | 'failed';

export interface SyncLog {
  id: string;
  syncType: string;
  status: SyncLogStatus;
  totalProcessed: number;
  totalUpserted: number;
  durationMs: number;
  errorMessage?: string | null;
  createdAt: number;
}
