'use client';

import { useCallback, useEffect, useRef } from 'react';
import L from 'leaflet';
import { LocateFixed, Navigation } from 'lucide-react';
import { clientHaversineMeters } from '@/components/client-utils';
import type { HotspotBin } from '@/lib/types';

export interface HotspotMapProps {
  bins: HotspotBin[];
  userLocation?: { lat: number; lng: number } | null;
  selectedBinId?: string | null;
  onSelectBin?: (binId: string) => void;
  onMapClick?: (lat: number, lng: number) => void;
  draftPin?: { lat: number; lng: number; radiusMeters: number } | null;
  heightClass?: string;
}

interface BinLayerEntry {
  marker: L.Marker;
  circle: L.Circle;
  bin: HotspotBin;
}

const DEFAULT_CENTER: [number, number] = [7.7796, 5.3168];

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function createBinDivIcon(isSelected: boolean): L.DivIcon {
  const size = isSelected ? 22 : 18;
  const ringClass = isSelected
    ? 'ring-4 ring-emerald-400/55 scale-110'
    : 'ring-4 ring-emerald-500/25';

  return L.divIcon({
    className: 'redosw-bin-pin',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -12],
    html: `<div class="h-full w-full rounded-full bg-emerald-500 border-2 border-zinc-950 shadow-lg shadow-emerald-500/40 ${ringClass} transition-transform"></div>`,
  });
}

function createUserDivIcon(): L.DivIcon {
  return L.divIcon({
    className: 'redosw-user-pin',
    iconSize: [18, 18],
    iconAnchor: [9, 9],
    html: `<div class="relative flex h-full w-full items-center justify-center">
      <span class="absolute h-6 w-6 animate-ping rounded-full bg-blue-500/45"></span>
      <span class="relative h-3.5 w-3.5 rounded-full bg-blue-500 border-2 border-white ring-4 ring-blue-500/30"></span>
    </div>`,
  });
}

function createDraftDivIcon(): L.DivIcon {
  return L.divIcon({
    className: 'redosw-draft-pin',
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    html: `<div class="h-full w-full rounded-full bg-sky-400 border-2 border-zinc-950 ring-4 ring-sky-400/35 shadow-lg shadow-sky-500/40"></div>`,
  });
}

export function HotspotMap({
  bins,
  userLocation,
  selectedBinId,
  onSelectBin,
  onMapClick,
  draftPin,
  heightClass = 'h-64',
}: HotspotMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const binsLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);
  const draftLayerRef = useRef<L.LayerGroup | null>(null);
  const entriesByIdRef = useRef<Map<string, BinLayerEntry>>(new Map());
  const hasFittedBoundsRef = useRef<boolean>(false);
  const prevDraftCoordsRef = useRef<string | null>(null);

  const onSelectBinRef = useRef(onSelectBin);
  const onMapClickRef = useRef(onMapClick);

  useEffect(() => {
    onSelectBinRef.current = onSelectBin;
  }, [onSelectBin]);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  const fitCampusBounds = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;

    const points: L.LatLngTuple[] = bins.map((b) => [b.lat, b.lng]);
    if (draftPin) {
      points.push([draftPin.lat, draftPin.lng]);
    }

    // Include userLocation in auto-bounds only if within 5km of a bin so off-campus testing doesn't zoom out to country scale
    if (userLocation && bins.length > 0) {
      const nearestDist = Math.min(
        ...bins.map((b) =>
          clientHaversineMeters(userLocation.lat, userLocation.lng, b.lat, b.lng),
        ),
      );
      if (nearestDist <= 5000) {
        points.push([userLocation.lat, userLocation.lng]);
      }
    }

    if (points.length === 0) {
      map.flyTo(DEFAULT_CENTER, 15, { duration: 0.6 });
      return;
    }

    if (points.length === 1) {
      map.flyTo(points[0], 16, { duration: 0.6 });
      return;
    }

    const bounds = L.latLngBounds(points);
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
  }, [bins, userLocation, draftPin]);

  const flyToUserGps = useCallback(() => {
    const map = mapRef.current;
    if (!map || !userLocation) return;
    map.flyTo([userLocation.lat, userLocation.lng], 17, { duration: 0.65 });
  }, [userLocation]);

  // Initialize Leaflet map once on mount and clean up strictly on unmount
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const entriesMap = entriesByIdRef.current;

    const map = L.map(el, {
      center: DEFAULT_CENTER,
      zoom: 15,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const cartoApiKey = process.env.NEXT_PUBLIC_CARTO_API_KEY?.trim();
    const cartoKeyQuery =
      cartoApiKey && cartoApiKey !== 'your_carto_basemaps_api_key_here'
        ? `?key=${encodeURIComponent(cartoApiKey)}`
        : '';

    const cartoLayer = L.tileLayer(
      `https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png${cartoKeyQuery}`,
      {
        maxZoom: 20,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      },
    );

    const osmFallback = L.tileLayer(
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        maxZoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      },
    );

    let cartoLoadedCount = 0;
    let cartoErrorCount = 0;
    let switchedToFallback = false;

    cartoLayer.on('tileload', () => {
      cartoLoadedCount += 1;
    });

    cartoLayer.on('tileerror', () => {
      cartoErrorCount += 1;
      if (!switchedToFallback && cartoLoadedCount === 0 && cartoErrorCount >= 3) {
        switchedToFallback = true;
        map.removeLayer(cartoLayer);
        osmFallback.addTo(map);
      }
    });

    cartoLayer.addTo(map);

    const binsLayer = L.layerGroup().addTo(map);
    const userLayer = L.layerGroup().addTo(map);
    const draftLayer = L.layerGroup().addTo(map);

    map.on('click', (event: L.LeafletMouseEvent) => {
      onMapClickRef.current?.(event.latlng.lat, event.latlng.lng);
    });

    mapRef.current = map;
    binsLayerRef.current = binsLayer;
    userLayerRef.current = userLayer;
    draftLayerRef.current = draftLayer;
    hasFittedBoundsRef.current = false;

    // Ensure Leaflet computes exact container dimensions after dynamic mount & layout changes
    const rafId = requestAnimationFrame(() => {
      map.invalidateSize();
    });

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(el);
    }

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      binsLayerRef.current = null;
      userLayerRef.current = null;
      draftLayerRef.current = null;
      entriesMap.clear();
      hasFittedBoundsRef.current = false;
    };
  }, []);

  // Build bin markers + geofence circles ONLY when `bins` list changes
  useEffect(() => {
    const map = mapRef.current;
    const layer = binsLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    entriesByIdRef.current.clear();

    bins.forEach((bin) => {
      const circle = L.circle([bin.lat, bin.lng], {
        radius: bin.radiusMeters,
        color: '#10b981',
        fillColor: '#10b981',
        fillOpacity: 0.12,
        weight: 1.25,
      }).addTo(layer);

      const marker = L.marker([bin.lat, bin.lng], {
        icon: createBinDivIcon(false),
      });

      const popupHtml = `
        <div style="min-width:190px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
            <span style="font-family:monospace;font-size:10px;font-weight:700;color:#6ee7b7;background:rgba(16,185,129,0.14);border:1px solid rgba(16,185,129,0.35);padding:2px 6px;border-radius:6px;">
              ${escapeHtml(bin.id)}
            </span>
            <span style="font-family:monospace;font-size:10px;color:#a1a1aa;">
              ${bin.radiusMeters}m zone
            </span>
          </div>
          <div style="font-size:13px;font-weight:700;color:#ffffff;line-height:1.3;">
            ${escapeHtml(bin.name)}
          </div>
          <div style="font-size:11px;color:#a1a1aa;margin-top:2px;margin-bottom:10px;">
            ${escapeHtml(bin.landmark)}
          </div>
          <a
            href="/scan?binId=${encodeURIComponent(bin.id)}"
            style="display:inline-flex;align-items:center;justify-content:center;width:100%;background:#10b981;color:#09090b;font-size:11px;font-weight:700;padding:6px 10px;border-radius:8px;text-decoration:none;"
          >
            Recycle Here →
          </a>
        </div>
      `;

      marker.bindPopup(popupHtml);
      marker.on('click', () => {
        onSelectBinRef.current?.(bin.id);
      });

      marker.addTo(layer);
      entriesByIdRef.current.set(bin.id, { marker, circle, bin });
    });

    if (!hasFittedBoundsRef.current && bins.length > 0) {
      hasFittedBoundsRef.current = true;
      const bounds = L.latLngBounds(bins.map((b) => [b.lat, b.lng]));
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
    }
  }, [bins]);

  // Update highlight styling and smooth flyTo without destroying existing markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    entriesByIdRef.current.forEach(({ marker, circle, bin }) => {
      const isSelected = selectedBinId === bin.id;
      marker.setIcon(createBinDivIcon(isSelected));
      circle.setStyle({
        fillOpacity: isSelected ? 0.24 : 0.12,
        weight: isSelected ? 2 : 1.25,
      });
    });

    if (!selectedBinId) return;
    const selectedEntry = entriesByIdRef.current.get(selectedBinId);
    if (!selectedEntry) return;

    map.flyTo([selectedEntry.bin.lat, selectedEntry.bin.lng], 17, {
      duration: 0.65,
    });
    selectedEntry.marker.openPopup();
  }, [selectedBinId, bins]);

  // Render live user GPS marker
  useEffect(() => {
    const layer = userLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    if (!userLocation) return;

    L.marker([userLocation.lat, userLocation.lng], {
      icon: createUserDivIcon(),
      interactive: false,
    }).addTo(layer);
  }, [userLocation]);

  // Render admin draft pin preview + geofence circle & pan when coordinates change
  useEffect(() => {
    const layer = draftLayerRef.current;
    const map = mapRef.current;
    if (!layer || !map) return;

    layer.clearLayers();
    if (!draftPin) {
      prevDraftCoordsRef.current = null;
      return;
    }

    L.circle([draftPin.lat, draftPin.lng], {
      radius: draftPin.radiusMeters,
      color: '#38bdf8',
      fillColor: '#38bdf8',
      fillOpacity: 0.16,
      weight: 1.75,
      dashArray: '5 5',
    }).addTo(layer);

    L.marker([draftPin.lat, draftPin.lng], {
      icon: createDraftDivIcon(),
      interactive: false,
    }).addTo(layer);

    const coordKey = `${draftPin.lat.toFixed(6)}:${draftPin.lng.toFixed(6)}`;
    if (prevDraftCoordsRef.current !== coordKey) {
      prevDraftCoordsRef.current = coordKey;
      map.flyTo([draftPin.lat, draftPin.lng], Math.max(map.getZoom(), 17), {
        duration: 0.55,
      });
    }
  }, [draftPin]);

  return (
    <div
      className={`relative w-full overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-950 ${heightClass}`}
    >
      <div ref={containerRef} className="h-full w-full" />

      <div className="absolute right-3 top-3 z-[500] flex items-center gap-1.5">
        {userLocation && (
          <button
            type="button"
            onClick={flyToUserGps}
            title="Fly to my live GPS position"
            className="inline-flex items-center gap-1 rounded-xl border border-blue-500/40 bg-zinc-950/90 px-2.5 py-1.5 text-[11px] font-semibold text-blue-300 shadow-lg backdrop-blur-md transition hover:bg-zinc-900"
          >
            <Navigation className="h-3 w-3 text-blue-400" />
            My GPS
          </button>
        )}

        <button
          type="button"
          onClick={fitCampusBounds}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/90 bg-zinc-950/90 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 shadow-lg backdrop-blur-md transition hover:border-emerald-500/50 hover:text-white"
        >
          <LocateFixed className="h-3.5 w-3.5 text-emerald-400" />
          Re-center
        </button>
      </div>
    </div>
  );
}
