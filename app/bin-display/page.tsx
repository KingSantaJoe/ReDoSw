'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import {
  MapPin,
  Recycle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ANTI_FRAUD_RULES, FUOYE_BINS } from '@/lib/catalog';
import type { BinTokenPayload, HotspotBin } from '@/lib/types';

function BinDisplayContent() {
  const searchParams = useSearchParams();
  const initialBinIdParam = searchParams.get('binId')?.trim() || '';

  const [bins, setBins] = useState<HotspotBin[]>(FUOYE_BINS);
  const [selectedBinId, setSelectedBinId] = useState<string>(
    initialBinIdParam || FUOYE_BINS[0].id,
  );
  const [tokenData, setTokenData] = useState<BinTokenPayload | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(
    ANTI_FRAUD_RULES.QR_WINDOW_SECONDS,
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Load dynamic bins from /api/bins on mount so newly pinned bins appear automatically
  useEffect(() => {
    let active = true;
    fetch('/api/bins', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as { bins?: HotspotBin[] };
      })
      .then((data) => {
        if (!active || !Array.isArray(data.bins) || data.bins.length === 0) {
          return;
        }
        const loadedBins = data.bins;
        setBins(loadedBins);
        setSelectedBinId((current) =>
          loadedBins.some((b) => b.id === current) ? current : loadedBins[0].id,
        );
      })
      .catch(() => {
        // Keep seeded FUOYE_BINS fallback if network fails
      });

    return () => {
      active = false;
    };
  }, []);

  const selectedBin = useMemo(
    () => bins.find((bin) => bin.id === selectedBinId) ?? bins[0],
    [bins, selectedBinId],
  );

  const fetchLiveToken = useCallback(async (binId: string) => {
    try {
      const response = await fetch(
        `/api/bin/token?binId=${encodeURIComponent(binId)}`,
        { cache: 'no-store' },
      );
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as BinTokenPayload;
      setTokenData(data);
      setSecondsLeft(data.expiresInSeconds);
      setErrorMsg(null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach token service';
      setErrorMsg(`Token sync failed: ${message}`);
    } finally {
      setIsRefreshing(false);
    }
  }, []);

  const handleManualSync = useCallback(() => {
    setIsRefreshing(true);
    void fetchLiveToken(selectedBinId);
  }, [fetchLiveToken, selectedBinId]);

  // Fetch immediately on mount and whenever the selected bin changes
  useEffect(() => {
    let active = true;
    fetch(`/api/bin/token?binId=${encodeURIComponent(selectedBinId)}`, {
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        return (await response.json()) as BinTokenPayload;
      })
      .then((data) => {
        if (!active) return;
        setTokenData(data);
        setSecondsLeft(data.expiresInSeconds);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (!active) return;
        const message =
          err instanceof Error ? err.message : 'Unable to reach token service';
        setErrorMsg(`Token sync failed: ${message}`);
      });

    return () => {
      active = false;
    };
  }, [selectedBinId]);

  // Smooth 1-second countdown timer that triggers refresh right on window rollover
  useEffect(() => {
    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          void fetchLiveToken(selectedBinId);
          return ANTI_FRAUD_RULES.QR_WINDOW_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [selectedBinId, fetchLiveToken]);

  // Render high-contrast QR code encoding { binId, token }
  useEffect(() => {
    if (!tokenData) {
      return;
    }

    let cancelled = false;
    const payload = JSON.stringify({
      binId: tokenData.binId,
      token: tokenData.token,
    });

    QRCode.toDataURL(payload, {
      width: 420,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#09090b',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg('Failed to render QR code image.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [tokenData]);

  const windowDuration =
    tokenData?.windowDurationSeconds ?? ANTI_FRAUD_RULES.QR_WINDOW_SECONDS;
  const progressPercent = Math.max(
    0,
    Math.min(100, (secondsLeft / windowDuration) * 100),
  );
  const shortToken = tokenData?.token
    ? `#${tokenData.token.slice(0, 8)}...`
    : '#--------';

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col justify-between selection:bg-emerald-500/30">
      {/* Subtle radial glow background */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 h-96 w-[44rem] rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="absolute bottom-0 right-0 h-80 w-96 rounded-full bg-sky-500/10 blur-3xl" />
      </div>

      {/* Top Kiosk Header */}
      <header className="relative z-10 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-400 to-sky-500 text-zinc-950 shadow-lg shadow-emerald-500/20">
              <Recycle className="h-6 w-6 stroke-[2.4]" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl font-bold tracking-tight text-white">
                  ReDoSw Smart Bin Kiosk
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-400">
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                  </span>
                  LIVE
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                FUOYE Campus PET Recycling Network • Build54
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <label
              htmlFor="bin-selector"
              className="text-xs font-medium uppercase tracking-wider text-zinc-400"
            >
              Active Station
            </label>
            <select
              id="bin-selector"
              value={selectedBinId}
              onChange={(e) => setSelectedBinId(e.target.value)}
              className="rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-sm font-medium text-zinc-100 shadow-sm outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/25"
            >
              {bins.map((bin) => (
                <option key={bin.id} value={bin.id}>
                  {bin.id} — {bin.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {/* Center QR Display Stage */}
      <main className="relative z-10 mx-auto flex w-full max-w-4xl flex-1 flex-col items-center justify-center px-6 py-8">
        <div className="w-full max-w-xl rounded-3xl border border-zinc-800 bg-zinc-900/75 p-7 shadow-2xl shadow-black/60 backdrop-blur-xl sm:p-9">
          {/* Station metadata */}
          <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-xs font-semibold tracking-wide text-sky-300">
                <Sparkles className="h-3.5 w-3.5" />
                {selectedBin.id}
              </div>
              <h2 className="mt-2.5 text-2xl font-bold tracking-tight text-white sm:text-3xl">
                {selectedBin.name}
              </h2>
              <p className="mt-1 flex items-center gap-1.5 text-sm text-zinc-400">
                <MapPin className="h-4 w-4 shrink-0 text-emerald-400" />
                {selectedBin.landmark} • {selectedBin.radiusMeters}m geofence
              </p>
            </div>

            <button
              type="button"
              onClick={handleManualSync}
              title="Force refresh token"
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-800/80 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-600 hover:bg-zinc-800 hover:text-white"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-emerald-400' : ''}`}
              />
              Sync
            </button>
          </div>

          {/* Crisp White QR Card */}
          <div className="flex flex-col items-center justify-center rounded-3xl bg-white p-6 shadow-inner sm:p-8">
            {qrDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrDataUrl}
                alt={`Live ReDoSw QR code for ${selectedBin.id}`}
                className="h-64 w-64 select-none sm:h-72 sm:w-72"
              />
            ) : (
              <div className="flex h-64 w-64 items-center justify-center rounded-2xl bg-zinc-100 text-sm font-medium text-zinc-500 sm:h-72 sm:w-72">
                Generating live QR...
              </div>
            )}
          </div>

          {/* Error banner if API unreachable */}
          {errorMsg && (
            <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-center text-xs font-medium text-rose-300">
              {errorMsg}
            </div>
          )}

          {/* Live 15s Countdown & Token Badge */}
          <div className="mt-6 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <div className="flex items-center gap-2 font-medium text-zinc-200">
                <span className="text-zinc-400">Rotates in</span>
                <span className="inline-flex min-w-[2.5rem] items-center justify-center rounded-lg bg-emerald-500/15 px-2 py-0.5 font-mono text-base font-bold text-emerald-400">
                  {secondsLeft}s
                </span>
              </div>

              <span className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 font-mono text-xs font-semibold text-sky-300">
                Session {shortToken}
              </span>
            </div>

            {/* Progress bar */}
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-sky-400 transition-all duration-700 ease-linear"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <p className="pt-1 text-center text-xs text-zinc-400">
              Scan this live QR in the{' '}
              <span className="font-semibold text-zinc-200">ReDoSw</span> app
              after scanning your bottle barcode and snapping a bin drop-off
              photo.
            </p>
          </div>
        </div>
      </main>

      {/* Anti-Spoofing Protocol Footer */}
      <footer className="relative z-10 border-t border-zinc-800/80 bg-zinc-950/80 py-4 text-center backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-center gap-2 px-6 text-xs text-zinc-400">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          <span>Single-use TOTP session • Screenshots expire in 15s</span>
        </div>
      </footer>
    </div>
  );
}

export default function BinDisplayPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
          Loading ReDoSw Smart Bin Kiosk...
        </div>
      }
    >
      <BinDisplayContent />
    </Suspense>
  );
}
