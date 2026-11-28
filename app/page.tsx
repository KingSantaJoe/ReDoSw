'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowRight,
  Crosshair,
  ExternalLink,
  MapPin,
  Navigation,
  Pin,
  QrCode,
  Recycle,
} from 'lucide-react';
import {
  DEMO_USER_ID,
  clientHaversineMeters,
  formatDistanceMeters,
  useDemoBypassGps,
} from '@/components/client-utils';
import { ANTI_FRAUD_RULES, FUOYE_BINS } from '@/lib/catalog';
import type { HotspotBin, WalletSummary } from '@/lib/types';

const HotspotMap = dynamic(
  () => import('@/components/HotspotMap').then((mod) => mod.HotspotMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-60 w-full rounded-2xl border border-zinc-800 bg-zinc-900/40" />
    ),
  },
);

export default function HomePage() {
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [bins, setBins] = useState<HotspotBin[]>(FUOYE_BINS);
  const [selectedBinId, setSelectedBinId] = useState<string | null>(null);
  const [demoBypassGps, setDemoBypassGps] = useDemoBypassGps();
  const [coords, setCoords] = useState<{
    lat: number;
    lng: number;
    accuracy: number;
  } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState<boolean>(false);

  useEffect(() => {
    let active = true;

    Promise.all([
      fetch(`/api/wallet?userId=${encodeURIComponent(DEMO_USER_ID)}`, {
        cache: 'no-store',
      }).then((res) =>
        res.ok ? (res.json() as Promise<WalletSummary>) : null,
      ),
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
        // Keep seeded fallback
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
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
  }, []);

  const handleRequestGpsNow = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsError('Geolocation unsupported');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy),
        });
        setGpsError(null);
        setIsLocating(false);
      },
      (err) => {
        setGpsError(err.message || 'Permission denied');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  }, []);

  const sortedBins = useMemo(() => {
    const withDistance = bins.map((bin) => {
      const distanceMeters = coords
        ? clientHaversineMeters(coords.lat, coords.lng, bin.lat, bin.lng)
        : null;
      return { bin, distanceMeters };
    });

    if (coords) {
      withDistance.sort((a, b) => {
        if (a.distanceMeters === null) return 1;
        if (b.distanceMeters === null) return -1;
        return a.distanceMeters - b.distanceMeters;
      });
    }

    return withDistance;
  }, [bins, coords]);

  const points = wallet?.points ?? 80;
  const totalGrams = wallet?.totalGramsDiverted ?? 0;
  const dailyUsed = wallet?.dailyCountUsed ?? 0;
  const dailyCap = wallet?.dailyCap ?? ANTI_FRAUD_RULES.DAILY_BOTTLE_CAP;
  const pointsToAirtime = Math.max(0, 100 - points);

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 pb-24 pt-4">
      {/* Top Bar */}
      <header className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500 text-zinc-950">
            <Recycle className="h-4 w-4 stroke-[2.5]" />
          </div>
          <div>
            <span className="text-sm font-semibold text-white">ReDoSw</span>
            <p className="text-[11px] text-zinc-500">FUOYE Campus</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <Link
            href="/admin"
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
          >
            <Pin className="h-3 w-3 text-zinc-400" />
            Admin
          </Link>
          <Link
            href="/bin-display"
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800 hover:text-white"
          >
            <QrCode className="h-3 w-3 text-zinc-400" />
            Kiosk
          </Link>
        </div>
      </header>

      {/* Compact Account Summary */}
      <section className="mb-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <p className="text-[11px] text-zinc-400">Balance</p>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="font-mono text-3xl font-bold tabular-nums text-white">
                {points}
              </span>
              <span className="text-xs font-medium text-zinc-400">
                pts (≈ ₦{points})
              </span>
            </div>
          </div>

          {pointsToAirtime === 0 ? (
            <Link
              href="/wallet"
              className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Redeem ₦100 →
            </Link>
          ) : (
            <span className="font-mono text-[11px] text-zinc-400">
              {pointsToAirtime} pts to ₦100 airtime
            </span>
          )}
        </div>

        <div className="mt-3.5 grid grid-cols-2 gap-2 border-t border-zinc-800 pt-3 text-xs">
          <div>
            <span className="text-zinc-500">Diverted: </span>
            <span className="font-mono font-medium tabular-nums text-zinc-200">
              {totalGrams}g PET
            </span>
          </div>
          <div className="text-right">
            <span className="text-zinc-500">Today: </span>
            <span className="font-mono font-medium tabular-nums text-zinc-200">
              {dailyUsed}/{dailyCap} bottles
            </span>
          </div>
        </div>
      </section>

      {/* Interactive Map */}
      <section className="mb-3">
        <HotspotMap
          bins={bins}
          userLocation={coords}
          selectedBinId={selectedBinId}
          onSelectBin={setSelectedBinId}
          heightClass="h-60"
        />
      </section>

      {/* Location & Stage Bypass Strip */}
      <section className="mb-5 flex items-center justify-between gap-2 rounded-xl border border-zinc-800 bg-zinc-900/40 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <Navigation
            className={`h-3.5 w-3.5 shrink-0 ${
              demoBypassGps
                ? 'text-blue-400'
                : coords
                  ? 'text-emerald-400'
                  : 'text-zinc-500'
            }`}
          />
          <span className="truncate text-zinc-300">
            {demoBypassGps
              ? 'Demo GPS bypass active'
              : coords
                ? `GPS ±${coords.accuracy}m`
                : gpsError
                  ? 'Location off'
                  : 'Locating...'}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!coords && (
            <button
              type="button"
              onClick={handleRequestGpsNow}
              disabled={isLocating}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-800"
            >
              <Crosshair
                className={`h-3 w-3 ${isLocating ? 'animate-spin' : ''}`}
              />
              Locate
            </button>
          )}

          <button
            type="button"
            role="switch"
            aria-checked={demoBypassGps}
            onClick={() => setDemoBypassGps(!demoBypassGps)}
            className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              demoBypassGps
                ? 'border-blue-500/40 bg-blue-500/15 text-blue-300'
                : 'border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {demoBypassGps ? 'Bypass: ON' : 'Bypass GPS'}
          </button>
        </div>
      </section>

      {/* Collection Points List */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h1 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Collection Points ({bins.length})
          </h1>
          <span className="text-[11px] text-zinc-500">15–30 pts / bottle</span>
        </div>

        <div className="space-y-2">
          {sortedBins.map(({ bin, distanceMeters }) => {
            const inGeofence =
              distanceMeters !== null && distanceMeters <= bin.radiusMeters;
            const isSelected = selectedBinId === bin.id;

            return (
              <article
                key={bin.id}
                onClick={() => setSelectedBinId(bin.id)}
                className={`cursor-pointer rounded-xl border p-3.5 transition ${
                  isSelected
                    ? 'border-emerald-500/60 bg-zinc-900'
                    : 'border-zinc-800 bg-zinc-900/40 hover:border-zinc-700'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-medium text-white">
                      {bin.name}
                    </h2>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-zinc-400">
                      <MapPin className="h-3 w-3 shrink-0 text-zinc-500" />
                      <span className="truncate">{bin.landmark}</span>
                    </p>
                  </div>

                  {demoBypassGps ? (
                    <span className="shrink-0 rounded border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 font-mono text-[10px] text-blue-300">
                      {distanceMeters !== null
                        ? formatDistanceMeters(distanceMeters)
                        : 'Bypass'}
                    </span>
                  ) : distanceMeters !== null ? (
                    <span
                      className={`shrink-0 rounded border px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums ${
                        inGeofence
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                          : 'border-zinc-800 bg-zinc-950 text-zinc-400'
                      }`}
                    >
                      {inGeofence
                        ? `${formatDistanceMeters(distanceMeters)} · In zone`
                        : formatDistanceMeters(distanceMeters)}
                    </span>
                  ) : (
                    <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                      {bin.radiusMeters}m zone
                    </span>
                  )}
                </div>

                <div
                  className="mt-3 flex items-center justify-between gap-2 border-t border-zinc-800/80 pt-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${bin.lat},${bin.lng}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
                  >
                    Directions
                    <ExternalLink className="h-3 w-3" />
                  </a>

                  <Link
                    href={`/scan?binId=${encodeURIComponent(bin.id)}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                  >
                    Drop Off
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}
