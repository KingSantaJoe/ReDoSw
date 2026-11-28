'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Compass,
  Leaf,
  MapPin,
  Navigation,
  Pin,
  QrCode,
  Recycle,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  DEMO_USER_ID,
  clientHaversineMeters,
  formatDistanceMeters,
  useDemoBypassGps,
} from '@/components/client-utils';
import { ANTI_FRAUD_RULES, FUOYE_BINS } from '@/lib/catalog';
import type { HotspotBin, WalletSummary } from '@/lib/types';

export default function HomePage() {
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [bins, setBins] = useState<HotspotBin[]>(FUOYE_BINS);
  const [demoBypassGps, setDemoBypassGps] = useDemoBypassGps();
  const [coords, setCoords] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
  } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    Promise.all([
      fetch(`/api/wallet?userId=${encodeURIComponent(DEMO_USER_ID)}`, {
        cache: 'no-store',
      }).then((res) => (res.ok ? (res.json() as Promise<WalletSummary>) : null)),
      fetch('/api/bins', { cache: 'no-store' }).then((res) =>
        res.ok ? (res.json() as Promise<{ bins?: HotspotBin[] }>) : null,
      ),
    ])
      .then(([walletData, binsData]) => {
        if (!active) return;
        if (walletData) {
          setWallet(walletData);
        }
        if (binsData?.bins && binsData.bins.length > 0) {
          setBins(binsData.bins);
        }
      })
      .catch(() => {
        // Retain fallback state cleanly
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (
      demoBypassGps ||
      typeof navigator === 'undefined' ||
      !navigator.geolocation
    ) {
      return;
    }

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setCoords({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: Math.round(position.coords.accuracy),
        });
        setGpsError(null);
      },
      (err) => {
        setGpsError(err.message || 'Location permission unavailable');
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 10000,
      },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [demoBypassGps]);

  const sortedBins = useMemo(() => {
    const withDistance = bins.map((bin) => {
      const distanceMeters =
        !demoBypassGps && coords
          ? clientHaversineMeters(coords.lat, coords.lng, bin.lat, bin.lng)
          : null;
      return { bin, distanceMeters };
    });

    if (!demoBypassGps && coords) {
      withDistance.sort((a, b) => {
        if (a.distanceMeters === null) return 1;
        if (b.distanceMeters === null) return -1;
        return a.distanceMeters - b.distanceMeters;
      });
    }

    return withDistance;
  }, [bins, coords, demoBypassGps]);

  const points = wallet?.points ?? 80;
  const totalGrams = wallet?.totalGramsDiverted ?? 0;
  const dailyUsed = wallet?.dailyCountUsed ?? 0;
  const dailyCap = wallet?.dailyCap ?? ANTI_FRAUD_RULES.DAILY_BOTTLE_CAP;
  const quotaPct = Math.min(100, Math.round((dailyUsed / dailyCap) * 100));

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 pb-24 pt-5">
      {/* Top Header */}
      <header className="mb-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-blue-500 text-zinc-950 shadow-lg shadow-emerald-500/20">
            <Recycle className="h-5 w-5 stroke-[2.4]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-base font-bold tracking-tight text-white">
                ReDoSw
              </span>
              <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                FUOYE
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Evidence-first PET rewards
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Link
            href="/admin"
            title="Admin Bin Pinning"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white"
          >
            <Pin className="h-3.5 w-3.5 text-blue-400" />
            Pin Bin
          </Link>
          <Link
            href="/bin-display"
            title="Live Bin Kiosk"
            className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white"
          >
            <QrCode className="h-3.5 w-3.5 text-emerald-400" />
            Kiosk
          </Link>
        </div>
      </header>

      {/* Hero Stats Card */}
      <section className="relative mb-4 overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900/70 p-5 shadow-xl">
        <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-emerald-500/10 blur-2xl" />

        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
              Available Balance
            </p>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="font-mono text-4xl font-bold tracking-tight tabular-nums text-white">
                {points}
              </span>
              <span className="text-sm font-semibold text-emerald-400">
                pts
              </span>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-800 bg-zinc-950/80 px-3 py-2 text-right">
            <div className="flex items-center justify-end gap-1 text-[11px] text-zinc-400">
              <Leaf className="h-3.5 w-3.5 text-emerald-400" />
              <span>PET Diverted</span>
            </div>
            <p className="mt-0.5 font-mono text-base font-bold tabular-nums text-zinc-100">
              {totalGrams}g
            </p>
          </div>
        </div>

        {/* Daily Quota Bar */}
        <div className="mt-5 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-zinc-400">Daily Bottle Quota</span>
            <span className="font-mono font-semibold tabular-nums text-zinc-200">
              {dailyUsed} / {dailyCap} today
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-blue-500 transition-all duration-500"
              style={{ width: `${quotaPct}%` }}
            />
          </div>
        </div>
      </section>

      {/* GPS Status & Demo Toggle Bar */}
      <section className="mb-5 flex items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          {demoBypassGps ? (
            <ShieldCheck className="h-4 w-4 shrink-0 text-blue-400" />
          ) : (
            <Navigation
              className={`h-4 w-4 shrink-0 ${
                coords ? 'text-emerald-400' : 'text-zinc-400'
              }`}
            />
          )}
          <div className="min-w-0">
            <p className="truncate text-xs font-medium text-zinc-200">
              {demoBypassGps
                ? 'Demo GPS Bypass Active'
                : coords
                  ? `GPS Locked (±${coords.accuracy}m)`
                  : gpsError
                    ? 'GPS Unavailable'
                    : 'Acquiring GPS signal...'}
            </p>
            <p className="truncate text-[11px] text-zinc-400">
              {demoBypassGps
                ? 'Geofence override enabled for stage demo'
                : coords
                  ? 'Bins sorted by proximity'
                  : 'Allow location or enable stage bypass'}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={demoBypassGps}
          onClick={() => setDemoBypassGps(!demoBypassGps)}
          className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
            demoBypassGps
              ? 'border-blue-500/50 bg-blue-500/20 text-blue-300'
              : 'border-zinc-700 bg-zinc-950 text-zinc-300 hover:border-zinc-600'
          }`}
        >
          {demoBypassGps ? 'Bypass: ON' : 'Demo GPS Bypass'}
        </button>
      </section>

      {/* Active Hotspot Bins List */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Compass className="h-4 w-4 text-emerald-400" />
            <h1 className="text-sm font-semibold tracking-tight text-white">
              Active Campus Hotspots ({bins.length})
            </h1>
          </div>
          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
            <Sparkles className="h-3 w-3 text-emerald-400" />
            15–25 pts / bottle
          </span>
        </div>

        {sortedBins.map(({ bin, distanceMeters }) => {
          const inGeofence =
            distanceMeters !== null && distanceMeters <= bin.radiusMeters;

          return (
            <article
              key={bin.id}
              className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 transition hover:border-zinc-700"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] font-semibold text-zinc-300">
                      {bin.id}
                    </span>
                    <span className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] tabular-nums text-zinc-400">
                      {bin.radiusMeters}m zone
                    </span>
                  </div>

                  <h2 className="mt-2 text-base font-semibold text-white">
                    {bin.name}
                  </h2>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-zinc-400">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                    <span className="truncate">{bin.landmark}</span>
                  </p>
                </div>

                {/* Live distance or bypass badge */}
                {demoBypassGps ? (
                  <span className="shrink-0 rounded-full border border-blue-500/30 bg-blue-500/15 px-2.5 py-1 text-[11px] font-semibold text-blue-300">
                    Bypass Active
                  </span>
                ) : distanceMeters !== null ? (
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums ${
                      inGeofence
                        ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                        : 'border-zinc-700 bg-zinc-950 text-zinc-300'
                    }`}
                  >
                    {formatDistanceMeters(distanceMeters)}
                  </span>
                ) : (
                  <span className="shrink-0 rounded-full border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-[11px] text-zinc-400">
                    GPS pending
                  </span>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
                <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                  {bin.lat.toFixed(4)}, {bin.lng.toFixed(4)}
                </span>

                <Link
                  href={`/scan?binId=${encodeURIComponent(bin.id)}`}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                >
                  Recycle Here
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </article>
          );
        })}
      </section>
    </main>
  );
}
