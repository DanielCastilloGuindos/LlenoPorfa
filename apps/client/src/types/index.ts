export type FuelId =
  | 'g95_e5'
  | 'diesel_a'
  | 'g98_e5'
  | 'diesel_premium'
  | 'glp'
  | 'gnc'
  | 'electric_kwh'
  | 'hydrogen_kg';

export type SortMode = 'price' | 'distance' | 'smart';

export type PriceTier = 'low' | 'medium' | 'high';

export interface FuelPrices {
  g95_e5: number | null;
  g98_e5: number | null;
  diesel_a: number | null;
  diesel_premium: number | null;
  glp: number | null;
  gnc?: number | null;
  electric_kwh?: number | null;
  hydrogen_kg?: number | null;
}

export interface Station {
  id: string;
  external_id?: string;
  type?: 'gas' | 'electric' | 'hydrogen';
  name?: string;
  brand: string;
  brand_or_operator?: string;
  address: string;
  municipality: string;
  province: string;
  postal_code: string;
  schedule: string;
  is_open_24h: boolean;
  latitude: number;
  longitude: number;
  distance_km: number | null;
  prices: FuelPrices;
  selected_fuel_price: number | null;
  price_tier: PriceTier | null;
  smart_score: number | null;
  last_synced_at?: number | null;
  lastSyncedAt?: number | null;
  metadata?: {
    connectors?: Array<{
      standard: string;
      powerKw: number;
      count: number;
      status?: string;
    }>;
    dispensers?: Array<{
      pressureBar: number;
      status?: string;
    }>;
    dataSource?: string;
    dataQuality?: string;
    priceQuality?: string;
    isEstimated?: boolean;
    sourceUpdatedAt?: string | null;
    [key: string]: any;
  };
}

export interface Coordinates {
  lat: number;
  lng: number;
}

export interface StationsApiResponse {
  count: number;
  fuel: FuelId;
  radius_km: number;
  center: Coordinates | null;
  average_price: number | null;
  min_price: number | null;
  max_price: number | null;
  updated_at: number | null;
  stations: Station[];
}

export interface FuelOption {
  id: FuelId;
  label: string;
  short_label: string;
}

export interface FiltersApiResponse {
  fuels: FuelOption[];
  popular_brands: string[];
  radius_options: number[];
  sort_options: { id: SortMode; label: string }[];
}

export interface Vehicle {
  id: string;
  alias: string;
  plate?: string;
  fuelType: FuelId;
  tankCapacityLiters: number;
  fiscalName?: string;
  fiscalNif?: string;
  isDefault?: boolean;
  brand: string;
  model: string;
  maintenanceRules?: MaintenanceRule[];
}

export type MaintenanceKind =
  | 'change'
  | 'review'
  | 'itv'
  | 'tyres'
  | 'brakes'
  | 'battery'
  | 'documentation'
  | 'other'
  // Legacy values kept so existing rules remain type-safe while they migrate.
  | 'oil'
  | 'inspection'
  | 'custom';

export interface MaintenanceRule {
  id: string;
  title: string;
  vehicleId: string;
  kind?: MaintenanceKind;
  startDate?: string;
  startOdometerKm?: number | null;
  intervalDays?: number | null;
  intervalMonths?: number | null;
  intervalKm?: number | null;
  targetOdometerKm?: number | null;
  customDueDate?: string;
  enabled?: boolean;
  completedAt?: string;
  completedOdometerKm?: number | null;
  snoozedUntil?: string;
}

export type MaintenanceAlertStatus = 'pending' | 'upcoming' | 'overdue';
export type MaintenanceAlertReason = 'date' | 'km' | 'date_and_km' | 'none';

export interface MaintenanceAlert {
  rule: MaintenanceRule;
  title: string;
  vehicleId: string;
  status: MaintenanceAlertStatus;
  reason: MaintenanceAlertReason;
  dueDate?: string;
  dueOdometerKm?: number;
  currentOdometerKm?: number;
}

export interface RefuelLog {
  id: string;
  stationName: string;
  stationId?: string;
  stationAddress?: string;
  date: string; // ISO string e.g. 2026-11-14T16:20
  fuelType: FuelId;
  pricePerLiter: number;
  liters: number;
  totalAmount: number;
  odometerKm?: number | null;
  notes?: string;
  savingsEur?: number;
  vehicleId?: string;
  vehicleAlias?: string;
  vehiclePlate?: string;
  receiptImage?: string;
  createdAt: number;
}

export interface UserSettings {
  defaultFuel: FuelId;
  defaultRadius: number;
  tankCapacityLiters: number;
  theme: 'light' | 'dark' | 'system';
  vehicles?: Vehicle[];
  activeVehicleId?: string;
  fiscalName?: string;
  fiscalNif?: string;
  nativeBackgroundRadar?: boolean;
}

export type TabId = 'search' | 'refuel' | 'map' | 'favorites' | 'settings';

export interface DailyMarketPoint {
  date: string;
  timestamp: number;
  brent_usd: number;
  eur_usd: number;
  crude_eur_barrel: number;
  crude_eur_liter: number;
}

export interface FuelTaxBreakdown {
  crude_cost: number;
  crude_pct: number;
  refining_margin: number;
  refining_margin_pct: number;
  ieh: number;
  ieh_pct: number;
  iva: number;
  iva_pct: number;
}

export interface FuelMarketDetails {
  name: string;
  ieh: number;
  iva_rate: number;
  pvp: number;
  is_real_avg: boolean;
  breakdown: FuelTaxBreakdown;
}

export interface MarketApiResponse {
  updated_at: number;
  brent_usd: number;
  eur_usd: number;
  crude_eur_barrel: number;
  crude_eur_liter: number;
  delta_24h_pct: number;
  delta_7d_pct: number;
  trend: 'rising' | 'falling' | 'stable';
  trend_message: string;
  history: DailyMarketPoint[];
  fuels: {
    g95_e5: FuelMarketDetails;
    diesel_a: FuelMarketDetails;
  };
}
