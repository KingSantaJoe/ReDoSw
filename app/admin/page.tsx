'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Crosshair,
  ExternalLink,
  MapPin,
  PlusCircle,
  QrCode,
  Recycle,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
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
      <div className="h-64 w-full animate-pulse rounded-3xl border border-zinc-800 bg-zinc-900/70" />
    ),
  },
);

export default function AdminPage() {
  const [bins, setBins] = useState<HotspotBin[]>(FUOYE_BINS);
  const [selectedBinId, setSelectedBinId] = useState<string | null>(null);
  const [isLoadingBins, setIsLoadingBins] = useState<boolean>(false);

  // Pin form state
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

  // Feedback banner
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
        // Keep fallback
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
          text: `GPS lock failed: ${error.message}. Make sure location permission is allowed.`,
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
        text: 'Please enter both a bin name and landmark.',
      });
      return;
    }

    if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) {
      setFeedback({
        type: 'error',
        text: 'Please provide valid Latitude and Longitude coordinates (or tap Use My Current GPS Location).',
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
        text: `Pinned ${data.bin.id} (${data.bin.name}) with ${data.bin.radiusMeters}m geofence.`,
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
        text: `Removed custom hotspot ${binId}.`,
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
        text: `${data.message} Balance: ${data.wallet?.points ?? 80} pts. Custom pinned bins preserved.`,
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
    <div className="min-h-screen bg-zinc-950 text-zinc-100 selection:bg-emerald-500/30">
      {/* Background Glow */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/3 h-96 w-[38rem] rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="absolute bottom-0 right-1/4 h-80 w-96 rounded-full bg-sky-500/10 blur-3xl" />
      </div>

      {/* Header */}
      <header className="relative z-10 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-sky-500 text-zinc-950 shadow-lg shadow-emerald-500/20">
              <Recycle className="h-6 w-6 stroke-[2.4]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-bold tracking-tight text-white">
                  ReDoSw Admin Bin Console
                </h1>
                <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-xs font-semibold text-sky-300">
                  STAGE OPS
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Drop live GPS hotspot pins & manage Build54 demo state
              </p>
            </div>
          </div>

          <Link
            href="/bin-display"
            className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-sm font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
          >
            <QrCode className="h-4 w-4" />
            Open Live Kiosk
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-6xl space-y-6 px-6 py-8">
        {/* Status Banner */}
        {feedback && (
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-sm ${
              feedback.type === 'success'
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
            }`}
          >
            <span>{feedback.text}</span>
            {feedback.newBinId && (
              <Link
                href={`/bin-display?binId=${encodeURIComponent(feedback.newBinId)}`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
              >
                <QrCode className="h-3.5 w-3.5" />
                Open Kiosk QR
              </Link>
            )}
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Map Tap-to-Pin + Pin New Bin Form + Stage Quick Controls */}
          <div className="space-y-6 lg:col-span-5">
            {/* Interactive Tap-to-Pin Map */}
            <section className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-4 shadow-xl backdrop-blur-xl">
              <div className="mb-3 flex items-center justify-between gap-2 px-1">
                <div>
                  <h2 className="text-sm font-bold text-white">
                    Tap Map to Drop or Fine-Tune Pin
                  </h2>
                  <p className="text-[11px] text-zinc-400">
                    {draftPin
                      ? `Previewing ${draftPin.radiusMeters}m geofence at ${draftPin.lat.toFixed(4)}, ${draftPin.lng.toFixed(4)}`
                      : 'Tap anywhere on the map or use GPS below'}
                  </p>
                </div>
                {draftPin && (
                  <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-sky-300">
                    Draft Pin
                  </span>
                )}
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
                heightClass="h-64"
              />
            </section>

            {/* Pin New Bin Card */}
            <section className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6 shadow-xl backdrop-blur-xl">
              <div className="mb-5 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-white">
                    Pin New Hotspot Bin
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Immediately active across tokens, geofence &amp; kiosk
                  </p>
                </div>
                <PlusCircle className="h-5 w-5 text-emerald-400" />
              </div>

              {/* 1-Tap GPS Button */}
              <button
                type="button"
                onClick={handleUseCurrentGps}
                disabled={isLocating}
                className="mb-5 flex w-full items-center justify-center gap-2 rounded-2xl border border-sky-500/40 bg-sky-500/15 px-4 py-3 text-sm font-semibold text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-60"
              >
                <Crosshair
                  className={`h-4 w-4 text-sky-400 ${isLocating ? 'animate-spin' : ''}`}
                />
                {isLocating
                  ? 'Acquiring High-Accuracy GPS...'
                  : 'Use My Current GPS Location'}
              </button>

              {gpsAccuracy !== null && (
                <div className="mb-4 flex items-center justify-between rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-300">
                  <span>GPS coordinates locked</span>
                  <span className="font-mono font-semibold">
                    Accuracy ±{gpsAccuracy}m
                  </span>
                </div>
              )}

              <form onSubmit={handlePinBin} className="space-y-4">
                <div>
                  <label
                    htmlFor="bin-name"
                    className="mb-1.5 block text-xs font-medium text-zinc-300"
                  >
                    Bin Name
                  </label>
                  <input
                    id="bin-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Build54 Hack Day Stage"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="bin-landmark"
                    className="mb-1.5 block text-xs font-medium text-zinc-300"
                  >
                    Landmark
                  </label>
                  <input
                    id="bin-landmark"
                    type="text"
                    required
                    value={landmark}
                    onChange={(e) => setLandmark(e.target.value)}
                    placeholder="Main Auditorium Entrance"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="bin-lat"
                      className="mb-1.5 block text-xs font-medium text-zinc-300"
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
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-white placeholder-zinc-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="bin-lng"
                      className="mb-1.5 block text-xs font-medium text-zinc-300"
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
                      className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-white placeholder-zinc-500 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                    />
                  </div>
                </div>

                <div>
                  <span className="mb-1.5 block text-xs font-medium text-zinc-300">
                    Geofence Radius
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {RADIUS_OPTIONS.map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setRadiusMeters(option)}
                        className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                          radiusMeters === option
                            ? 'border-emerald-500 bg-emerald-500/20 text-emerald-300'
                            : 'border-zinc-700 bg-zinc-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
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
                  className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-400 to-sky-400 px-4 py-3 text-sm font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-60"
                >
                  <MapPin className="h-4 w-4" />
                  {isSubmitting ? 'Pinning Hotspot...' : 'Pin Hotspot Bin'}
                </button>
              </form>
            </section>

            {/* Stage Quick Controls Card */}
            <section className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6 shadow-xl backdrop-blur-xl">
              <div className="mb-4 flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-white">
                    Stage Quick Controls
                  </h2>
                  <p className="text-xs text-zinc-400">
                    Prep demo-student before judging (preserves custom pins)
                  </p>
                </div>
                <ShieldAlert className="h-5 w-5 text-amber-400" />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => void handleAdminReset(false)}
                  className="flex items-center justify-center gap-2 rounded-xl border border-zinc-700 bg-zinc-800/90 px-4 py-2.5 text-sm font-semibold text-zinc-100 transition hover:border-emerald-500/50 hover:bg-zinc-800 disabled:opacity-60"
                >
                  <RefreshCw className="h-4 w-4 text-emerald-400" />
                  Reset Cooldown &amp; QR
                </button>

                <button
                  type="button"
                  disabled={isResetting}
                  onClick={() => void handleAdminReset(true)}
                  className="flex items-center justify-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm font-semibold text-amber-200 transition hover:bg-amber-500/20 disabled:opacity-60"
                >
                  <RotateCcw className="h-4 w-4 text-amber-400" />
                  Full Demo Reset
                </button>
              </div>
            </section>
          </div>

          {/* Right Column: Active Bins List */}
          <section className="rounded-3xl border border-zinc-800 bg-zinc-900/75 p-6 shadow-xl backdrop-blur-xl lg:col-span-7">
            <div className="mb-5 flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white">
                  Active Campus Hotspot Bins ({bins.length})
                </h2>
                <p className="text-xs text-zinc-400">
                  Launch any bin on the projector kiosk or remove custom pins
                </p>
              </div>

              <button
                type="button"
                onClick={() => void loadBins()}
                disabled={isLoadingBins}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-800/80 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isLoadingBins ? 'animate-spin text-emerald-400' : ''}`}
                />
                Refresh
              </button>
            </div>

            <div className="space-y-3">
              {bins.map((bin) => {
                const isSeed = SEED_BIN_IDS.has(bin.id);
                const isSelected = selectedBinId === bin.id;
                return (
                  <div
                    key={bin.id}
                    onClick={() => setSelectedBinId(bin.id)}
                    className={`flex cursor-pointer flex-col justify-between gap-4 rounded-2xl border p-4 transition sm:flex-row sm:items-center ${
                      isSelected
                        ? 'border-emerald-500/60 bg-emerald-500/10'
                        : 'border-zinc-800 bg-zinc-950/70 hover:border-zinc-700'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-xs font-semibold text-sky-300">
                          {bin.id}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${
                            isSeed
                              ? 'border border-zinc-700 bg-zinc-800 text-zinc-400'
                              : 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          }`}
                        >
                          {isSeed ? 'Seed' : 'Custom Pin'}
                        </span>
                        <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-xs text-zinc-300">
                          {bin.radiusMeters}m geofence
                        </span>
                      </div>

                      <h3 className="text-base font-bold text-white">
                        {bin.name}
                      </h3>
                      <p className="text-xs text-zinc-400">{bin.landmark}</p>
                      <p className="font-mono text-xs text-zinc-500">
                        {bin.lat.toFixed(6)}, {bin.lng.toFixed(6)}
                      </p>
                    </div>

                    <div
                      className="flex shrink-0 items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <Link
                        href={`/bin-display?binId=${encodeURIComponent(bin.id)}`}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                        Open Kiosk QR
                      </Link>

                      {!isSeed && (
                        <button
                          type="button"
                          disabled={deletingId === bin.id}
                          onClick={() => void handleDeleteBin(bin.id)}
                          title={`Delete ${bin.id}`}
                          className="inline-flex items-center gap-1 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          {deletingId === bin.id ? '...' : 'Delete'}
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
