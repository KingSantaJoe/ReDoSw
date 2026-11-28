'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowLeft,
  Crosshair,
  MapPin,
  QrCode,
  Recycle,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { FUOYE_BINS } from '@/lib/catalog';
import type { HotspotBin, WalletSummary } from '@/lib/types';

const SEED_BIN_IDS = new Set(FUOYE_BINS.map((b) => b.id));
const RADIUS_OPTIONS = [30, 60, 100] as const;

const HotspotMap = dynamic(
  () => import('@/components/HotspotMap').then((mod) => mod.HotspotMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-64 w-full rounded-2xl border border-zinc-800 bg-zinc-900/40" />
    ),
  },
);

export default function AdminPage() {
  const [bins, setBins] = useState<HotspotBin[]>(FUOYE_BINS);
  const [selectedBinId, setSelectedBinId] = useState<string | null>(null);
  const [isLoadingBins, setIsLoadingBins] = useState<boolean>(false);

  const [name, setName] = useState<string>('');
  const [landmark, setLandmark] = useState<string>('');
  const [lat, setLat] = useState<string>('');
  const [lng, setLng] = useState<string>('');
  const [radiusMeters, setRadiusMeters] = useState<number>(60);
  const [gpsAccuracy, setGpsAccuracy] = useState<number | null>(null);
  const [adminUserLocation, setAdminUserLocation] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState<boolean>(false);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    newBinId?: string;
  } | null>(null);

  const loadBins = useCallback(async () => {
    setIsLoadingBins(true);
    try {
      const res = await fetch('/api/bins', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { bins: HotspotBin[] };
      if (Array.isArray(data.bins)) {
        setBins(data.bins);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load bins';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setIsLoadingBins(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/bins', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { bins?: HotspotBin[] };
      })
      .then((data) => {
        if (active && Array.isArray(data.bins)) {
          setBins(data.bins);
        }
      })
      .catch(() => {
        // Retain fallback
      });

    return () => {
      active = false;
    };
  }, []);

  const handleUseCurrentGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFeedback({
        type: 'error',
        text: 'Geolocation is not supported by this browser.',
      });
      return;
    }

    setIsLocating(true);
    setFeedback(null);

    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLat(position.coords.latitude.toFixed(6));
        setLng(position.coords.longitude.toFixed(6));
        setAdminUserLocation({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
        });
        setSelectedBinId(null);
        setGpsAccuracy(Math.round(position.coords.accuracy));
        setIsLocating(false);
      },
      (error) => {
        setIsLocating(false);
        setFeedback({
          type: 'error',
          text: `GPS lock failed: ${error.message}`,
        });
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0,
      },
    );
  };

  const handlePinBin = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const parsedLat = Number.parseFloat(lat);
    const parsedLng = Number.parseFloat(lng);

    if (!name.trim() || !landmark.trim()) {
      setFeedback({
        type: 'error',
        text: 'Enter both a station name and landmark.',
      });
      return;
    }

    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      setFeedback({
        type: 'error',
        text: 'Provide valid coordinates via GPS or by clicking the map.',
      });
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/bins', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          landmark: landmark.trim(),
          lat: parsedLat,
          lng: parsedLng,
          radiusMeters,
        }),
      });

      const data = (await res.json()) as { bin?: HotspotBin; error?: string };
      if (!res.ok || !data.bin) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      setBins((prev) => [...prev, data.bin as HotspotBin]);
      setSelectedBinId(data.bin.id);
      setName('');
      setLandmark('');
      setLat('');
      setLng('');
      setGpsAccuracy(null);
      setFeedback({
        type: 'success',
        text: `Added ${data.bin.id} (${data.bin.name}).`,
        newBinId: data.bin.id,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to pin bin';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteBin = async (binId: string) => {
    setDeletingId(binId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/bins?id=${encodeURIComponent(binId)}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as { success?: boolean; error?: string };
      if (!res.ok || !data.success) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      setBins((prev) => prev.filter((b) => b.id !== binId));
      setFeedback({
        type: 'success',
        text: `Deleted ${binId}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to delete bin';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setDeletingId(null);
    }
  };

  const handleAdminReset = async (fullReset: boolean) => {
    setIsResetting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/admin/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fullReset }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        message?: string;
        wallet?: WalletSummary;
      };
      if (!res.ok || !data.success) {
        throw new Error(data.message || `HTTP ${res.status}`);
      }
      setFeedback({
        type: 'success',
        text: `${data.message} (${data.wallet?.points ?? 80} pts).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Reset failed';
      setFeedback({ type: 'error', text: msg });
    } finally {
      setIsResetting(false);
    }
  };

  const draftPin = useMemo(() => {
    const parsedLat = Number.parseFloat(lat);
    const parsedLng = Number.parseFloat(lng);
    if (
      !Number.isFinite(parsedLat) ||
      !Number.isFinite(parsedLng) ||
      parsedLat < -90 ||
      parsedLat > 90 ||
      parsedLng < -180 ||
      parsedLng > 180
    ) {
      return null;
    }
    return { lat: parsedLat, lng: parsedLng, radiusMeters };
  }, [lat, lng, radiusMeters]);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800 bg-zinc-950">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              App
            </Link>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500 text-zinc-950">
                <Recycle className="h-4 w-4 stroke-[2.5]" />
              </div>
              <div>
                <h1 className="text-sm font-semibold text-white">
                  Station Admin
                </h1>
              </div>
            </div>
          </div>

          <Link
            href="/bin-display"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
          >
            <QrCode className="h-3.5 w-3.5 text-emerald-400" />
            Kiosk Display
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-5 px-5 py-6">
        {feedback && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs ${
              feedback.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
            }`}
          >
            <span>{feedback.text}</span>
            {feedback.newBinId && (
              <Link
                href={`/bin-display?binId=${encodeURIComponent(feedback.newBinId)}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
              >
                <QrCode className="h-3.5 w-3.5" />
                Open Kiosk QR
              </Link>
            )}
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-5">
            {/* Map Picker */}
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-3.5">
              <div className="mb-2.5 flex items-center justify-between px-0.5">
                <span className="text-xs font-medium text-zinc-300">
                  {draftPin
                    ? `Draft: ${draftPin.lat.toFixed(5)}, ${draftPin.lng.toFixed(5)} (${draftPin.radiusMeters}m)`
                    : 'Click map to choose pin coordinates'}
                </span>
              </div>

              <HotspotMap
                bins={bins}
                userLocation={adminUserLocation}
                selectedBinId={selectedBinId}
                onSelectBin={setSelectedBinId}
                draftPin={draftPin}
                onMapClick={(clickedLat, clickedLng) => {
                  setLat(clickedLat.toFixed(6));
                  setLng(clickedLng.toFixed(6));
                  setGpsAccuracy(null);
                  setSelectedBinId(null);
                }}
                heightClass="h-60"
              />
            </section>

            {/* Pin Form */}
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
              <h2 className="mb-3 text-sm font-semibold text-white">
                Add Collection Station
              </h2>

              <button
                type="button"
                onClick={handleUseCurrentGps}
                disabled={isLocating}
                className="mb-4 flex w-full items-center justify-center gap-2 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-medium text-zinc-100 hover:bg-zinc-800 disabled:opacity-60"
              >
                <Crosshair
                  className={`h-3.5 w-3.5 text-emerald-400 ${isLocating ? 'animate-spin' : ''}`}
                />
                {isLocating
                  ? 'Reading GPS...'
                  : 'Use My Current GPS Location'}
              </button>

              {gpsAccuracy !== null && (
                <p className="mb-3 font-mono text-[11px] text-emerald-400">
                  GPS locked (±{gpsAccuracy}m)
                </p>
              )}

              <form onSubmit={handlePinBin} className="space-y-3">
                <div>
                  <label
                    htmlFor="bin-name"
                    className="mb-1 block text-xs text-zinc-400"
                  >
                    Station name
                  </label>
                  <input
                    id="bin-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Auditorium Entrance"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white placeholder-zinc-600 outline-none focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="bin-landmark"
                    className="mb-1 block text-xs text-zinc-400"
                  >
                    Landmark
                  </label>
                  <input
                    id="bin-landmark"
                    type="text"
                    required
                    value={landmark}
                    onChange={(e) => setLandmark(e.target.value)}
                    placeholder="Beside Build54 Registration Desk"
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white placeholder-zinc-600 outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label
                      htmlFor="bin-lat"
                      className="mb-1 block text-xs text-zinc-400"
                    >
                      Latitude
                    </label>
                    <input
                      id="bin-lat"
                      type="number"
                      step="any"
                      required
                      value={lat}
                      onChange={(e) => setLat(e.target.value)}
                      placeholder="7.781000"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-white placeholder-zinc-600 outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bin-lng"
                      className="mb-1 block text-xs text-zinc-400"
                    >
                      Longitude
                    </label>
                    <input
                      id="bin-lng"
                      type="number"
                      step="any"
                      required
                      value={lng}
                      onChange={(e) => setLng(e.target.value)}
                      placeholder="5.318200"
                      className="w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-white placeholder-zinc-600 outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <span className="mb-1 block text-xs text-zinc-400">
                    Geofence radius
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {RADIUS_OPTIONS.map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setRadiusMeters(option)}
                        className={`rounded-lg border py-1.5 font-mono text-xs font-medium transition ${
                          radiusMeters === option
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-300'
                            : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {option}m
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  <MapPin className="h-3.5 w-3.5" />
                  {isSubmitting ? 'Saving...' : 'Pin Hotspot Bin'}
                </button>
              </form>
            </section>

            {/* Demo Reset */}
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5">
              <h2 className="mb-3 text-sm font-semibold text-white">
                Demo State Controls
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => void handleAdminReset(false)}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 hover:border-zinc-700 disabled:opacity-60"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
                  Reset Cooldown &amp; QR
                </button>

                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => void handleAdminReset(true)}
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 hover:border-zinc-700 disabled:opacity-60"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
                  Full Demo Reset
                </button>
              </div>
            </section>
          </div>

          {/* Stations List */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Stations ({bins.length})
              </h2>
              <button
                type="button"
                onClick={() => void loadBins()}
                disabled={isLoadingBins}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:text-white"
              >
                <RefreshCw
                  className={`h-3 w-3 ${isLoadingBins ? 'animate-spin' : ''}`}
                />
                Refresh
              </button>
            </div>

            <div className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-950">
              {bins.map((bin) => {
                const isSeed = SEED_BIN_IDS.has(bin.id);
                const isSelected = selectedBinId === bin.id;
                return (
                  <div
                    key={bin.id}
                    onClick={() => setSelectedBinId(bin.id)}
                    className={`flex cursor-pointer flex-col justify-between gap-3 p-3.5 transition sm:flex-row sm:items-center ${
                      isSelected ? 'bg-zinc-900' : 'hover:bg-zinc-900/50'
                    }`}
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-emerald-400">
                          {bin.id}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {bin.radiusMeters}m
                        </span>
                        {!isSeed && (
                          <span className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400">
                            Custom
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-medium text-white">
                        {bin.name}
                      </h3>
                      <p className="text-xs text-zinc-400">{bin.landmark}</p>
                      <p className="font-mono text-[11px] text-zinc-500">
                        {bin.lat.toFixed(6)}, {bin.lng.toFixed(6)}
                      </p>
                    </div>

                    <div
                      className="flex shrink-0 items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Link
                        href={`/bin-display?binId=${encodeURIComponent(bin.id)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
                      >
                        <QrCode className="h-3.5 w-3.5 text-emerald-400" />
                        Open Kiosk QR
                      </Link>

                      {!isSeed && (
                        <button
                          type="button"
                          disabled={deletingId === bin.id}
                          onClick={() => void handleDeleteBin(bin.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
