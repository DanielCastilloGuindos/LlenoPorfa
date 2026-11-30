import type { StationType, SyncResultDto } from '@llenoporfa/common';
import { SyncGasStationsUseCase } from '../../application/use-cases/sync/SyncGasStationsUseCase.js';
import { SyncElectricStationsUseCase } from '../../application/use-cases/sync/SyncElectricStationsUseCase.js';
import { SyncHydrogenStationsUseCase } from '../../application/use-cases/sync/SyncHydrogenStationsUseCase.js';
import { SyncCrudeOilPriceUseCase } from '../../application/use-cases/sync/SyncCrudeOilPriceUseCase.js';
import { LibSqlStationRepository } from '../../infrastructure/database/LibSqlStationRepository.js';
import { LibSqlMarketRepository } from '../../infrastructure/database/LibSqlMarketRepository.js';
import { LibSqlSyncLogRepository } from '../../infrastructure/database/LibSqlSyncLogRepository.js';
import { corsHeaders } from './stationsController.js';

let syncServices: {
  stationRepo: LibSqlStationRepository;
  syncGas: SyncGasStationsUseCase;
  syncElectric: SyncElectricStationsUseCase;
  syncHydrogen: SyncHydrogenStationsUseCase;
  syncCrude: SyncCrudeOilPriceUseCase;
  syncLogRepo: LibSqlSyncLogRepository;
} | null = null;

function getSyncServices() {
  if (syncServices) return syncServices;

  const stationRepo = new LibSqlStationRepository();
  const marketRepo = new LibSqlMarketRepository();
  syncServices = {
    stationRepo,
    syncGas: new SyncGasStationsUseCase(stationRepo),
    syncElectric: new SyncElectricStationsUseCase(stationRepo),
    syncHydrogen: new SyncHydrogenStationsUseCase(stationRepo),
    syncCrude: new SyncCrudeOilPriceUseCase(marketRepo),
    syncLogRepo: new LibSqlSyncLogRepository(),
  };

  return syncServices;
}

async function runAndRecord(
  syncType: StationType | 'crude',
  execute: () => Promise<SyncResultDto>
): Promise<SyncResultDto> {
  const startedAt = Date.now();
  let result: SyncResultDto;

  try {
    result = await execute();
  } catch (err: any) {
    result = {
      type: syncType,
      success: false,
      totalProcessed: 0,
      totalUpserted: 0,
      durationMs: Date.now() - startedAt,
      timestamp: Date.now(),
      errors: [err?.message || String(err)],
    };
  }

  try {
    await getSyncServices().syncLogRepo.save({
      id: `sync_${result.type}_${result.timestamp}_${Math.random().toString(36).slice(2, 8)}`,
      syncType: result.type,
      status: result.success ? 'success' : 'failed',
      totalProcessed: result.totalProcessed,
      totalUpserted: result.totalUpserted,
      durationMs: result.durationMs,
      errorMessage: result.errors?.join('; ') ?? null,
      createdAt: result.timestamp,
    });
  } catch (err) {
    console.error('[SyncController] Failed to persist sync log:', err);
  }

  return result;
}

export async function handleSyncGas(): Promise<Response> {
  const result = await runAndRecord('gas', () => getSyncServices().syncGas.execute());
  return new Response(JSON.stringify(result), {
    status: result.success ? 200 : 500,
    headers: corsHeaders,
  });
}

export async function handleSyncElectric(): Promise<Response> {
  const result = await runAndRecord('electric', () => getSyncServices().syncElectric.execute());
  return new Response(JSON.stringify(result), {
    status: result.success ? 200 : 500,
    headers: corsHeaders,
  });
}

export async function handleSyncHydrogen(): Promise<Response> {
  const result = await runAndRecord('hydrogen', () => getSyncServices().syncHydrogen.execute());
  return new Response(JSON.stringify(result), {
    status: result.success ? 200 : 500,
    headers: corsHeaders,
  });
}

export async function handleSyncCrude(): Promise<Response> {
  const result = await runAndRecord('crude', () => getSyncServices().syncCrude.execute());
  return new Response(JSON.stringify(result), {
    status: result.success ? 200 : 500,
    headers: corsHeaders,
  });
}

export async function handleSyncAll(): Promise<Response> {
  const { syncGas, syncElectric, syncHydrogen, syncCrude } = getSyncServices();
  const start = Date.now();
  console.log('[SyncController] Executing full sync pipeline (gas, electric, hydrogen, crude)...');

  const [gasRes, electricRes, hydrogenRes, crudeRes] = await Promise.all([
    runAndRecord('gas', () => syncGas.execute()),
    runAndRecord('electric', () => syncElectric.execute()),
    runAndRecord('hydrogen', () => syncHydrogen.execute()),
    runAndRecord('crude', () => syncCrude.execute()),
  ]);

  const allSuccess = gasRes.success && electricRes.success && hydrogenRes.success && crudeRes.success;

  return new Response(
    JSON.stringify({
      success: allSuccess,
      durationMs: Date.now() - start,
      timestamp: Date.now(),
      results: {
        gas: gasRes,
        electric: electricRes,
        hydrogen: hydrogenRes,
        crude: crudeRes,
      },
    }),
    {
      status: allSuccess ? 200 : 207,
      headers: corsHeaders,
    }
  );
}

export async function handleGetSyncStatus(): Promise<Response> {
  const { stationRepo, syncLogRepo } = getSyncServices();
  const [counts, lastGas, lastElectric, lastHydrogen, recentSyncs] = await Promise.all([
    stationRepo.countByType(),
    stationRepo.getLastSyncTime('gas'),
    stationRepo.getLastSyncTime('electric'),
    stationRepo.getLastSyncTime('hydrogen'),
    syncLogRepo.findRecent(),
  ]);

  return new Response(
    JSON.stringify({
      activeStations: counts,
      lastSync: {
        gas: lastGas,
        electric: lastElectric,
        hydrogen: lastHydrogen,
      },
      recentSyncs,
      timestamp: Date.now(),
    }),
    {
      status: 200,
      headers: corsHeaders,
    }
  );
}
