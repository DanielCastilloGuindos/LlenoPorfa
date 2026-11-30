import { describe, expect, it } from 'bun:test';
import type { Station, StationDailyPrice, StationRepository, StationType } from '@llenoporfa/common';
import { SyncGasStationsUseCase } from '../src/application/use-cases/sync/SyncGasStationsUseCase';

const station: Station = {
  id: 'miteco_1',
  externalId: '1',
  type: 'gas',
  name: 'Test',
  brandOrOperator: 'Test',
  address: 'Calle Test',
  municipality: 'Madrid',
  province: 'Madrid',
  postalCode: '28001',
  latitude: 40.4,
  longitude: -3.7,
  isOpen24h: true,
  isActive: true,
  lastSyncedAt: Date.now(),
  prices: {
    g95_e5: 1.5,
    g98_e5: null,
    diesel_a: 1.4,
    diesel_premium: null,
    glp: null,
  },
};

class SyncRepository implements StationRepository {
  deactivated: { type: StationType; externalIds: string[] } | null = null;

  async save(): Promise<void> {}
  async saveBatch(): Promise<void> {}
  async deactivateMissing(type: StationType, externalIds: string[]): Promise<number> {
    this.deactivated = { type, externalIds };
    return 0;
  }
  async findById(): Promise<Station | null> {
    return null;
  }
  async findByExternalId(): Promise<Station | null> {
    return null;
  }
  async findInBoundingBox(): Promise<Station[]> {
    return [];
  }
  async findAllActive(): Promise<Station[]> {
    return [];
  }
  async saveDailyPrice(): Promise<void> {}
  async saveDailyPricesBatch(): Promise<void> {}
  async getDailyPricesForStation(): Promise<StationDailyPrice[]> {
    return [];
  }
  async getDailyAveragePrices(): Promise<{ date: string; avg_g95: number | null; avg_diesel: number | null }[]> {
    return [];
  }
  async countByType(): Promise<Record<StationType, number>> {
    return { gas: 0, electric: 0, hydrogen: 0 };
  }
  async getLastSyncTime(): Promise<number | null> {
    return null;
  }
}

describe('SyncGasStationsUseCase', () => {
  it('updates the received catalog and deactivates stations absent from MITECO', async () => {
    const repository = new SyncRepository();
    const mitecoClient = {
      fetchAllStations: async () => ({
        stations: [station],
        prices: [],
      }),
    };

    const result = await new SyncGasStationsUseCase(repository, mitecoClient as any).execute();

    expect(result.success).toBe(true);
    expect(repository.deactivated).toEqual({ type: 'gas', externalIds: ['1'] });
  });

  it('keeps the existing catalog when MITECO returns no stations', async () => {
    const repository = new SyncRepository();
    const mitecoClient = {
      fetchAllStations: async () => ({ stations: [], prices: [] }),
    };

    const result = await new SyncGasStationsUseCase(repository, mitecoClient as any).execute();

    expect(result.success).toBe(false);
    expect(repository.deactivated).toBeNull();
  });
});
