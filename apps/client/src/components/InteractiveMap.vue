<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, watch, nextTick } from 'vue';
import { Navigation, Plus, Minus, X, Heart } from 'lucide-vue-next';
import type { Station, Coordinates } from '../types';
import { useGeolocation } from '../composables/useGeolocation';
import { useStations } from '../composables/useStations';
import { useVisitDetector } from '../composables/useVisitDetector';
import { useHaptics } from '../composables/useHaptics';
import { useFavorites } from '../composables/useFavorites';

const props = defineProps<{
  stations: Station[];
  selectedStation: Station | null;
  hoveredStationId?: string | null;
  center?: Coordinates | null;
  isActive?: boolean;
}>();

const emit = defineEmits<{
  (e: 'select-station', station: Station | null): void;
  (e: 'open-detail', station: Station): void;
}>();

const mapContainer = ref<HTMLElement | null>(null);
let mapInstance: any = null;
let L: any = null;
let tileLayer: any = null;
let markersLayer: any = null;
let userMarker: any = null;
let resizeObserver: ResizeObserver | null = null;
const markerMap = new Map<
  string,
  { marker: any; signature: string; stations: Station[] }
>();
let renderFrameId: number | null = null;
let renderTimer: ReturnType<typeof setTimeout> | null = null;
let interactionEndTimer: ReturnType<typeof setTimeout> | null = null;
let isMapInteracting = false;
let queuedMarkerRender = false;
let lastObservedCenter: Coordinates | null = null;

const { locationState, requestCurrentLocation } = useGeolocation();
const { calculateTankSavings, fuel } = useStations();
const { registerPendingVisit } = useVisitDetector();
const { favorites, isFavorite, toggleFavorite } = useFavorites();
const { light, medium } = useHaptics();

// 100% Free OpenStreetMap tile URL (Token-free and API-key free)
const OSM_TILES = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
const FAVORITE_HEART_ICON = `
  <svg class="map-favorite-indicator" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z" />
  </svg>
`;

interface ClusterGroup {
  isCluster: boolean;
  latitude: number;
  longitude: number;
  stations: Station[];
  minPrice: number | null;
  count: number;
}

const computeClusters = (stationList: Station[], zoom: number): ClusterGroup[] => {
  if (!mapInstance || zoom >= 15 || stationList.length <= 1) {
    return stationList.map((s) => ({
      isCluster: false,
      latitude: s.latitude,
      longitude: s.longitude,
      stations: [s],
      minPrice: s.selected_fuel_price,
      count: 1,
    }));
  }

  // 56px radius cluster threshold for clean Airbnb / Apple Maps density.
  // The grid avoids comparing every station with every other station.
  const clusterRadius = 56;
  const groups: ClusterGroup[] = [];
  const visited = new Set<string>();
  const positions = stationList.map((station) =>
    mapInstance.latLngToLayerPoint([station.latitude, station.longitude])
  );
  const buckets = new Map<string, number[]>();

  const getBucketKey = (x: number, y: number) =>
    `${Math.floor(x / clusterRadius)}:${Math.floor(y / clusterRadius)}`;

  stationList.forEach((station, index) => {
    if (props.selectedStation?.id === station.id) return;
    const position = positions[index];
    const key = getBucketKey(position.x, position.y);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.push(index);
    } else {
      buckets.set(key, [index]);
    }
  });

  for (let i = 0; i < stationList.length; i++) {
    const s1 = stationList[i];
    if (visited.has(s1.id)) continue;

    // Selected station is never swallowed by a cluster
    if (props.selectedStation?.id === s1.id) {
      visited.add(s1.id);
      groups.push({
        isCluster: false,
        latitude: s1.latitude,
        longitude: s1.longitude,
        stations: [s1],
        minPrice: s1.selected_fuel_price,
        count: 1,
      });
      continue;
    }

    const p1 = positions[i];
    const clusterStations: Station[] = [s1];
    visited.add(s1.id);

    const bucketX = Math.floor(p1.x / clusterRadius);
    const bucketY = Math.floor(p1.y / clusterRadius);

    // Only nearby buckets can contain a station within the cluster radius.
    for (let x = bucketX - 1; x <= bucketX + 1; x++) {
      for (let y = bucketY - 1; y <= bucketY + 1; y++) {
        const bucket = buckets.get(`${x}:${y}`);
        if (!bucket) continue;

        for (const j of bucket) {
          if (j <= i) continue;

          const s2 = stationList[j];
          if (visited.has(s2.id) || props.selectedStation?.id === s2.id) continue;

          const p2 = positions[j];
          const dist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
          if (dist < clusterRadius) {
            clusterStations.push(s2);
            visited.add(s2.id);
          }
        }
      }
    }

    if (clusterStations.length === 1) {
      groups.push({
        isCluster: false,
        latitude: s1.latitude,
        longitude: s1.longitude,
        stations: [s1],
        minPrice: s1.selected_fuel_price,
        count: 1,
      });
    } else {
      const avgLat =
        clusterStations.reduce((sum, s) => sum + s.latitude, 0) / clusterStations.length;
      const avgLng =
        clusterStations.reduce((sum, s) => sum + s.longitude, 0) / clusterStations.length;
      let minP: number | null = null;
      for (const s of clusterStations) {
        if (s.selected_fuel_price !== null && (minP === null || s.selected_fuel_price < minP)) {
          minP = s.selected_fuel_price;
        }
      }

      groups.push({
        isCluster: true,
        latitude: avgLat,
        longitude: avgLng,
        stations: clusterStations,
        minPrice: minP,
        count: clusterStations.length,
      });
    }
  }

  return groups;
};

const initMap = async () => {
  if (typeof window === 'undefined' || !mapContainer.value) return;

  L = await import('leaflet');
  await import('leaflet/dist/leaflet.css');

  const defaultCenter = props.center || { lat: 40.4168, lng: -3.7038 };

  mapInstance = L.map(mapContainer.value, {
    center: [defaultCenter.lat, defaultCenter.lng],
    zoom: 13,
    zoomControl: false,
    inertia: true,
    inertiaDeceleration: 3400,
    inertiaMaxSpeed: 2200,
    wheelDebounceTime: 60,
    wheelPxPerZoomLevel: 120,
    zoomDelta: 1,
    zoomSnap: 1,
    fadeAnimation: true,
    markerZoomAnimation: true,
    zoomAnimation: true,
    zoomAnimationThreshold: 4,
  });

  tileLayer = L.tileLayer(OSM_TILES, {
    attribution: ATTRIBUTION,
    maxZoom: 19,
    noWrap: true,
    keepBuffer: 4,
  }).addTo(mapInstance);

  markersLayer = L.layerGroup().addTo(mapInstance);

  mapInstance.on('click', () => {
    emit('select-station', null);
  });

  mapInstance.on('movestart', handleMapInteractionStart);
  mapInstance.on('zoomstart', handleMapZoomStart);
  mapInstance.on('moveend', () => {
    handleMapInteractionEnd();
    scheduleStationMarkerRender();
  });
  mapInstance.on('zoomend', () => {
    handleMapZoomEnd();
    scheduleStationMarkerRender();
  });

  lastObservedCenter = { ...defaultCenter };
  renderUserLocation();
  renderStationMarkers();

  if (window.ResizeObserver && mapContainer.value) {
    resizeObserver = new ResizeObserver(() => {
      invalidateSize();
    });
    resizeObserver.observe(mapContainer.value);
  }

  invalidateSize();
};

const invalidateSize = () => {
  if (!mapInstance) return;
  nextTick(() => {
    mapInstance?.invalidateSize();
    setTimeout(() => {
      if (mapInstance) mapInstance.invalidateSize();
    }, 150);
  });
};

const panToStation = (station: Station) => {
  if (!mapInstance) return;
  mapInstance.setView([station.latitude, station.longitude], 16, { animate: true });
};

defineExpose({
  invalidateSize,
  panToStation,
});

const renderUserLocation = () => {
  if (!mapInstance || !L || !locationState.value.coords) return;

  const coords = locationState.value.coords;

  if (userMarker) {
    userMarker.setLatLng([coords.lat, coords.lng]);
    return;
  }

  const userIcon = L.divIcon({
    className: 'user-pin-wrapper',
    html: '<div class="user-location-pin"></div>',
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });

  userMarker = L.marker([coords.lat, coords.lng], {
    icon: userIcon,
    zIndexOffset: 600,
  }).addTo(mapInstance);
};

const getMarkerKey = (item: ClusterGroup) => {
  if (!item.isCluster) return `station:${item.stations[0].id}`;
  return `cluster:${item.stations.map((station) => station.id).sort().join('|')}`;
};

const getMarkerSignature = (item: ClusterGroup) => {
  if (item.isCluster) {
    return `cluster:${item.count}:${item.minPrice ?? 'none'}`;
  }

  const station = item.stations[0];
  const isSelected = props.selectedStation?.id === station.id;
  const isHovered = props.hoveredStationId === station.id;
  const isFavoriteStation = isFavorite(station.id);

  return [
    station.id,
    station.price_tier || 'medium',
    station.selected_fuel_price ?? 'none',
    isFavoriteStation ? 'favorite' : 'regular',
    isSelected || isHovered ? 'selected' : 'regular',
  ].join(':');
};

const createMarkerIcon = (item: ClusterGroup): any => {
  if (item.isCluster) {
    const minPriceStr = item.minPrice ? item.minPrice.toFixed(3) : '---';
    return L.divIcon({
      className: 'clean-cluster-wrapper',
      html: `
        <div class="clean-cluster-pin">
          <span class="cluster-count">${item.count}</span>
          <span class="cluster-price tabular-nums">${minPriceStr} €</span>
        </div>
      `,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
    });
  }

  const station = item.stations[0];
  const tier = station.price_tier || 'medium';
  const isSelected = props.selectedStation?.id === station.id;
  const isHovered = props.hoveredStationId === station.id;
  const priceStr = station.selected_fuel_price ? station.selected_fuel_price.toFixed(3) : '---';
  const isFavoriteStation = isFavorite(station.id);
  const favoriteIcon = isFavoriteStation ? FAVORITE_HEART_ICON : '';
  const markerWidth = isFavoriteStation ? 92 : 74;

  return L.divIcon({
    className: 'airbnb-pin-wrapper',
    html: `
      <div class="airbnb-price-pin pin-${tier} ${isSelected || isHovered ? 'pin-selected' : ''}">
        ${favoriteIcon}
        <span class="price-val tabular-nums">${priceStr} €</span>
      </div>
    `,
    iconSize: [markerWidth, 28],
    iconAnchor: [markerWidth / 2, 14],
  });
};

const removeMarker = (key: string, record: { marker: any }) => {
  if (markersLayer?.hasLayer(record.marker)) {
    markersLayer.removeLayer(record.marker);
  }
  markerMap.delete(key);
};

const getViewportStations = () => {
  if (!mapInstance) return props.stations;

  const bounds = mapInstance.getBounds().pad(0.35);
  return props.stations.filter((station) => bounds.contains([station.latitude, station.longitude]));
};

const renderStationMarkers = () => {
  if (!mapInstance || !L || !markersLayer) return;

  if (isMapInteracting) {
    queuedMarkerRender = true;
    return;
  }

  const viewportStations = getViewportStations();

  if (viewportStations.length === 0) {
    markerMap.forEach((record) => {
      if (markersLayer.hasLayer(record.marker)) markersLayer.removeLayer(record.marker);
    });
    markerMap.clear();
    return;
  }

  const currentZoom = mapInstance.getZoom();
  const clusters = computeClusters(viewportStations, currentZoom);
  const visibleMarkerKeys = new Set<string>();

  for (const item of clusters) {
    const key = getMarkerKey(item);
    const signature = getMarkerSignature(item);
    const existing = markerMap.get(key);
    const marker = existing?.marker || L.marker([item.latitude, item.longitude], {
      icon: createMarkerIcon(item),
      zIndexOffset: item.isCluster ? 200 : props.selectedStation?.id === item.stations[0].id ? 1000 : 100,
    });

    if (!existing) {
      if (item.isCluster) {
        marker.on('click', () => {
          light();
          const current = markerMap.get(key);
          const stations = current?.stations || item.stations;
          const bounds = L.latLngBounds(stations.map((station) => [station.latitude, station.longitude]));
          mapInstance.fitBounds(bounds, { padding: [60, 60], maxZoom: 16 });
        });
      } else {
        marker.on('click', (e: any) => {
          light();
          L.DomEvent.stopPropagation(e);
          const current = markerMap.get(key);
          const station = current?.stations[0] || item.stations[0];
          emit('select-station', station);
          mapInstance.panTo([station.latitude, station.longitude], {
            animate: true,
            duration: 0.35,
          });
        });
      }
      marker.addTo(markersLayer);
    } else if (existing.signature !== signature) {
      marker.setIcon(createMarkerIcon(item));
    }

    const currentLatLng = marker.getLatLng();
    if (currentLatLng.lat !== item.latitude || currentLatLng.lng !== item.longitude) {
      marker.setLatLng([item.latitude, item.longitude]);
    }
    marker.setZIndexOffset(
      item.isCluster ? 200 : props.selectedStation?.id === item.stations[0].id ? 1000 : 100
    );
    markerMap.set(key, { marker, signature, stations: item.stations });
    visibleMarkerKeys.add(key);
  }

  markerMap.forEach((record, key) => {
    if (!visibleMarkerKeys.has(key)) removeMarker(key, record);
  });
};

const cancelScheduledMarkerRender = () => {
  if (renderFrameId !== null) {
    window.cancelAnimationFrame(renderFrameId);
    renderFrameId = null;
  }
  if (renderTimer !== null) {
    window.clearTimeout(renderTimer);
    renderTimer = null;
  }
};

const scheduleStationMarkerRender = (delay = 0) => {
  queuedMarkerRender = true;
  if (isMapInteracting || typeof window === 'undefined') return;

  cancelScheduledMarkerRender();

  if (delay > 0) {
    renderTimer = window.setTimeout(() => {
      renderTimer = null;
      scheduleStationMarkerRender();
    }, delay);
    return;
  }

  renderFrameId = window.requestAnimationFrame(() => {
    renderFrameId = null;
    if (isMapInteracting) return;
    if (!queuedMarkerRender) return;
    queuedMarkerRender = false;
    renderStationMarkers();
  });
};

const handleMapInteractionStart = () => {
  isMapInteracting = true;
  cancelScheduledMarkerRender();
  mapContainer.value?.classList.add('map--interacting');
  if (interactionEndTimer !== null) {
    window.clearTimeout(interactionEndTimer);
    interactionEndTimer = null;
  }
};

const handleMapInteractionEnd = () => {
  if (typeof window === 'undefined') return;
  if (interactionEndTimer !== null) window.clearTimeout(interactionEndTimer);
  interactionEndTimer = window.setTimeout(() => {
    interactionEndTimer = null;
    isMapInteracting = false;
    mapContainer.value?.classList.remove('map--interacting');
    if (queuedMarkerRender) scheduleStationMarkerRender();
  }, 70);
};

const handleMapZoomStart = () => {
  handleMapInteractionStart();
  mapContainer.value?.classList.add('map--zooming');
};

const handleMapZoomEnd = () => {
  mapContainer.value?.classList.remove('map--zooming');
  handleMapInteractionEnd();
};

const updateMapCenter = (center: Coordinates | null) => {
  if (!mapInstance || !center) return;

  const previous = lastObservedCenter;
  lastObservedCenter = { ...center };
  if (!previous) return;

  const changed = Math.abs(previous.lat - center.lat) > 0.0001 || Math.abs(previous.lng - center.lng) > 0.0001;
  if (!changed || isMapInteracting) return;

  mapInstance.flyTo([center.lat, center.lng], mapInstance.getZoom(), {
    animate: true,
    duration: 0.55,
  });
};

const zoomIn = () => {
  light();
  mapInstance?.zoomIn();
};

const zoomOut = () => {
  light();
  mapInstance?.zoomOut();
};

const centerOnUser = async () => {
  medium();
  if (locationState.value.name !== 'Mi Ubicación actual') {
    try {
      await requestCurrentLocation();
    } catch (e) {
      return;
    }
  }
  if (mapInstance && locationState.value.coords) {
    mapInstance.flyTo([locationState.value.coords.lat, locationState.value.coords.lng], 15, {
      duration: 1.1,
    });
  }
};

const navigationUrl = computed(() => {
  if (!props.selectedStation) return '#';
  const isApple =
    typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.userAgent);
  if (isApple) {
    return `https://maps.apple.com/?daddr=${props.selectedStation.latitude},${props.selectedStation.longitude}&dirflg=d`;
  }
  return `https://www.google.com/maps/dir/?api=1&destination=${props.selectedStation.latitude},${props.selectedStation.longitude}`;
});

const handleNavigate = () => {
  if (props.selectedStation) {
    registerPendingVisit(props.selectedStation, 'direct_nav', fuel.value);
  }
};

const toggleSelectedFavorite = () => {
  if (!props.selectedStation) return;
  toggleFavorite(props.selectedStation);
  light();
};

watch(
  () => props.stations,
  () => scheduleStationMarkerRender(),
  { deep: false }
);

watch(
  () => props.selectedStation,
  () => scheduleStationMarkerRender()
);

watch(
  () => props.hoveredStationId,
  () => scheduleStationMarkerRender()
);

watch(
  favorites,
  () => scheduleStationMarkerRender(),
  { deep: true }
);

watch(
  () => locationState.value.coords,
  (coords) => {
    renderUserLocation();
    updateMapCenter(coords);
  }
);

watch(
  () => props.center,
  (center) => updateMapCenter(center || null),
  { deep: true }
);

watch(
  () => props.isActive,
  (active) => {
    if (active) invalidateSize();
  }
);

onMounted(() => {
  initMap();
  window.addEventListener('orientationchange', invalidateSize);
  window.addEventListener('resize', invalidateSize);
});

onBeforeUnmount(() => {
  window.removeEventListener('orientationchange', invalidateSize);
  window.removeEventListener('resize', invalidateSize);
  resizeObserver?.disconnect();
  cancelScheduledMarkerRender();
  if (interactionEndTimer !== null) window.clearTimeout(interactionEndTimer);
  markerMap.clear();
  if (mapInstance) {
    mapInstance.remove();
    mapInstance = null;
  }
});
</script>

<template>
  <div class="map-wrapper">
    <div ref="mapContainer" class="leaflet-map-element"></div>

    <!-- Floating Map Controls (Zoom + Recenter) on the top right -->
    <div class="map-controls">
      <button class="map-ctrl-btn" @click="zoomIn" title="Acercar" aria-label="Acercar">
        <Plus :size="18" />
      </button>
      <button class="map-ctrl-btn" @click="zoomOut" title="Alejar" aria-label="Alejar">
        <Minus :size="18" />
      </button>
      <button
        class="map-ctrl-btn gps-btn"
        :class="{ active: locationState.loading }"
        @click="centerOnUser"
        title="Centrar en mi ubicación"
        aria-label="Centrar en mi ubicación"
      >
        <Navigation :size="18" />
      </button>
    </div>

    <!-- Mobile Floating Bottom Preview Card when a station is clicked on map -->
    <div
      v-if="selectedStation"
      class="mobile-bottom-station-card"
      @click="emit('open-detail', selectedStation)"
    >
      <button
        class="dismiss-btn"
        @click.stop="emit('select-station', null)"
        aria-label="Cerrar vista previa"
      >
        <X :size="16" />
      </button>

      <div class="card-main-layout">
        <div class="meta-col">
          <div class="title-row">
            <h4 class="station-brand">{{ selectedStation.brand }}</h4>
            <span
              v-if="selectedStation.distance_km !== null"
              class="station-distance tabular-nums"
            >
              {{ selectedStation.distance_km }} km
            </span>
          </div>
          <p class="station-address">{{ selectedStation.address }}</p>

          <div
            v-if="calculateTankSavings(selectedStation.selected_fuel_price) > 0.5"
            class="savings-chip tabular-nums"
          >
            <span>Ahorro ~{{ calculateTankSavings(selectedStation.selected_fuel_price).toFixed(2) }} €</span>
          </div>
        </div>

        <div class="action-col" @click.stop>
          <button
            class="preview-favorite-btn"
            :class="{ active: isFavorite(selectedStation.id) }"
            type="button"
            :aria-pressed="isFavorite(selectedStation.id)"
            :aria-label="isFavorite(selectedStation.id) ? 'Quitar de favoritos' : 'Guardar en favoritos'"
            @click.stop="toggleSelectedFavorite"
          >
            <Heart :size="18" :fill="isFavorite(selectedStation.id) ? 'currentColor' : 'none'" />
          </button>
          <div class="price-box tabular-nums">
            <span class="price-val">
              {{
                selectedStation.selected_fuel_price
                  ? selectedStation.selected_fuel_price.toFixed(3)
                  : '---'
              }}
            </span>
            <span class="price-unit">€/L</span>
          </div>

          <a
            :href="navigationUrl"
            target="_blank"
            rel="noopener noreferrer"
            class="direct-go-btn"
            title="Iniciar navegación"
            aria-label="Ir a gasolinera"
            @click="handleNavigate"
          >
            <Navigation :size="15" />
            <span>Ir</span>
          </a>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use "../styles/mixins" as *;

.map-wrapper {
  width: 100%;
  height: 100%;
  position: relative;
  overflow: hidden;
  min-height: 280px;

  @include mobile {
    height: 100%;
    min-height: calc(100dvh - var(--bottom-nav-height) - var(--safe-bottom));
  }
}

.leaflet-map-element {
  width: 100%;
  height: 100%;
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
}

// Floating controls on the right
.map-controls {
  position: absolute;
  top: var(--map-controls-top, calc(var(--safe-top) + 12px));
  right: 12px;
  z-index: 400;
  display: flex;
  flex-direction: column;
  gap: 6px;

  @include mobile {
    top: var(--map-controls-top, calc(var(--safe-top) + 70px));
  }

  @include desktop {
    top: var(--map-controls-top, 20px);
    right: 20px;
  }

  .map-ctrl-btn {
    width: 40px;
    height: 40px;
    min-width: 40px;
    min-height: 40px;
    border-radius: var(--radius-md);
    background: var(--bg-surface);
    color: var(--text-main);
    border: 1px solid var(--border-color);
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
    @include flex-center;
    transition: transform var(--transition-fast), background-color var(--transition-fast);

    &:hover {
      background: var(--bg-surface-subtle);
    }

    &:active {
      transform: scale(0.95);
    }

    &.gps-btn {
      color: var(--text-main);

      &.active {
        color: var(--color-primary);
      }
    }
  }
}

// Mobile bottom preview sheet (Compact Apple Maps / Uber style)
.mobile-bottom-station-card {
  position: absolute;
  bottom: calc(var(--bottom-nav-height) + var(--safe-bottom) + 12px);
  left: 14px;
  right: 14px;
  z-index: 500;
  background: var(--bg-surface);
  border: 1px solid var(--border-color);
  border-radius: var(--radius-lg);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
  padding: 14px 16px;
  cursor: pointer;
  animation: slideUp 0.22s ease-out;

  @include desktop {
    max-width: 400px;
    left: 20px;
    right: auto;
    bottom: 24px;
  }

  .dismiss-btn {
    position: absolute;
    top: 8px;
    right: 8px;
    color: var(--text-muted);
    min-width: 30px;
    min-height: 30px;
    @include flex-center;
    border-radius: var(--radius-full);
    &:hover {
      color: var(--text-main);
    }
  }

  .card-main-layout {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .meta-col {
    display: flex;
    flex-direction: column;
    gap: 3px;
    flex: 1;
    min-width: 0;

    .title-row {
      display: flex;
      align-items: baseline;
      gap: 6px;

      .station-brand {
        font-size: 1rem;
        font-weight: 700;
        color: var(--text-main);
        @include truncate;
      }

      .station-distance {
        font-size: 0.775rem;
        font-weight: 600;
        color: var(--text-muted);
        flex-shrink: 0;
      }
    }

    .station-address {
      font-size: 0.75rem;
      color: var(--text-muted);
      @include truncate;
    }

    .savings-chip {
      margin-top: 3px;
      display: inline-flex;
      align-items: center;
      background: var(--savings-bg);
      color: var(--savings-green);
      border: 1px solid var(--savings-border);
      font-size: 0.7rem;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: var(--radius-sm);
      align-self: flex-start;
    }
  }

  .action-col {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 6px;
    padding-top: 30px;
    flex-shrink: 0;

    .preview-favorite-btn {
      position: absolute;
      top: 8px;
      right: 44px;
      z-index: 2;
      width: 34px;
      height: 34px;
      min-width: 34px;
      min-height: 34px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--radius-full);
      color: var(--text-muted);
      background: var(--bg-surface-subtle);
      border: 1px solid var(--border-color);
      transition: color var(--transition-fast), background-color var(--transition-fast), transform var(--transition-fast);

      &:hover {
        color: #ef4444;
      }

      &:active {
        transform: scale(0.94);
      }

      &.active {
        color: #ef4444;
        background: rgba(239, 68, 68, 0.1);
        border-color: rgba(239, 68, 68, 0.3);
      }
    }

    .price-box {
      display: flex;
      align-items: baseline;
      gap: 2px;

      .price-val {
        font-size: 1.35rem;
        font-weight: 800;
        color: var(--text-main);
        letter-spacing: -0.02em;
        line-height: 1;
      }

      .price-unit {
        font-size: 0.7rem;
        font-weight: 600;
        color: var(--text-muted);
      }
    }

    .direct-go-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      padding: 6px 16px;
      border-radius: var(--radius-full);
      background: var(--btn-primary-bg);
      color: var(--btn-primary-text);
      font-weight: 700;
      font-size: 0.825rem;
      min-height: 34px;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12);
      transition: opacity var(--transition-fast);

      &:hover {
        opacity: 0.9;
      }

      &:active {
        transform: scale(0.96);
      }
    }
  }
}

@keyframes slideUp {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
