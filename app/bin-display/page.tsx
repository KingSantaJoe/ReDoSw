'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  Check,
  Copy,
  MapPin,
  Recycle,
  RefreshCw,
} from 'lucide-react';
import { ANTI_FRAUD_RULES, FUOYE_BINS } from '@/lib/catalog';
import type {
  BinActivityEvent,
  BinTokenPayload,
  HotspotBin,
} from '@/lib/types';

interface BinEventState {
  binId: string;
  event: BinActivityEvent;
}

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
  const [copiedToken, setCopiedToken] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [binEvent, setBinEvent] = useState<BinEventState | null>(null);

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
        // Keep seeded FUOYE_BINS fallback
      });

    return () => {
      active = false;
    };
  }, []);

  const selectedBin = useMemo(
    () => bins.find((bin) => bin.id === selectedBinId) ?? bins[0],
    [bins, selectedBinId],
  );

  useEffect(() => {
    let active = true;
    const pollStatus = async () => {
      try {
        const response = await fetch(
          `/api/bin/status?binId=${encodeURIComponent(selectedBinId)}`,
          { cache: 'no-store' },
        );
        if (!response.ok) return;
        const data = (await response.json()) as {
          event?: BinActivityEvent | null;
        };
        const event = data.event;
        if (!active || !event) return;
        const timestampMs = Date.parse(event.timestamp);
        if (
          Number.isNaN(timestampMs) ||
          Date.now() - timestampMs >= 8000
        ) {
          setBinEvent(null);
          return;
        }
        setBinEvent((current) =>
          current?.binId === selectedBinId &&
          current.event.timestamp === event.timestamp
            ? current
            : { binId: selectedBinId, event },
        );
      } catch {
        // Keep the latest kiosk status while polling retries.
      }
    };

    void pollStatus();
    const interval = setInterval(() => void pollStatus(), 2000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [selectedBinId]);

  useEffect(() => {
    if (!binEvent) return;
    const remainingMs = Math.max(
      0,
      8000 - (Date.now() - Date.parse(binEvent.event.timestamp)),
    );
    const timeout = setTimeout(() => setBinEvent(null), remainingMs);
    return () => clearTimeout(timeout);
  }, [binEvent]);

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

  // High-contrast QR with wide quiet zone (margin: 4) and L error correction so laptop/phone cameras read off screens easily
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
      width: 440,
      margin: 4,
      errorCorrectionLevel: 'L',
      color: {
        dark: '#000000',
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

  const handleCopyToken = async () => {
    if (!tokenData?.token) return;
    try {
      await navigator.clipboard.writeText(tokenData.token);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const windowDuration =
    tokenData?.windowDurationSeconds ?? ANTI_FRAUD_RULES.QR_WINDOW_SECONDS;
  const progressPercent = Math.max(
    0,
    Math.min(100, (secondsLeft / windowDuration) * 100),
  );

  return (
    <div className="flex min-h-screen flex-col justify-between bg-zinc-950 text-zinc-100">
      <header className="border-b border-zinc-800 bg-zinc-950">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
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
                <div className="flex items-center gap-2">
                  <h1 className="text-sm font-semibold text-white">
                    ReDoSw Bin Kiosk
                  </h1>
                  <span className="inline-flex items-center gap-1.5 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    ACTIVE
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="bin-selector" className="text-xs text-zinc-400">
              Station:
            </label>
            <select
              id="bin-selector"
              value={selectedBinId}
              onChange={(e) => setSelectedBinId(e.target.value)}
              className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 outline-none focus:border-emerald-500"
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

      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-5 py-8">
        <div className="w-full rounded-2xl border border-zinc-800 bg-zinc-900/60 p-6 sm:p-8">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <span className="font-mono text-xs font-semibold text-emerald-400">
                {selectedBin.id}
              </span>
              <h2 className="mt-0.5 text-xl font-semibold text-white sm:text-2xl">
                {selectedBin.name}
              </h2>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-zinc-400">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                {selectedBin.landmark} ({selectedBin.radiusMeters}m zone)
              </p>
            </div>

            <button
              type="button"
              onClick={handleManualSync}
              title="Refresh token"
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs text-zinc-300 hover:border-zinc-700 hover:text-white"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin text-emerald-400' : ''}`}
              />
              Refresh
            </button>
          </div>

          <div className="flex flex-col items-center justify-center rounded-2xl bg-white p-5 sm:p-7">
            {qrDataUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={qrDataUrl}
                alt={`QR code for ${selectedBin.id}`}
                className="h-64 w-64 select-none sm:h-72 sm:w-72"
              />
            ) : (
              <div className="flex h-64 w-64 items-center justify-center bg-zinc-100 text-xs text-zinc-500 sm:h-72 sm:w-72">
                Loading QR...
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-center font-mono text-xs text-rose-300">
              {errorMsg}
            </div>
          )}

          {binEvent?.binId === selectedBinId && (
            <div
              aria-live="polite"
              className={`mt-4 rounded-lg border px-3 py-2 text-center text-sm font-semibold ${
                binEvent.event.type === 'accepted'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
              }`}
            >
              {binEvent.event.type === 'accepted'
                ? `Bottle accepted +${binEvent.event.points} pts`
                : 'Rejected'}
            </div>
          )}

          <div className="mt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-zinc-400">Rotates in</span>
                <span className="font-mono text-sm font-bold tabular-nums text-emerald-400">
                  {secondsLeft}s
                </span>
              </div>

              <button
                type="button"
                onClick={() => void handleCopyToken()}
                title="Copy 12-char token for manual fallback"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1 font-mono text-xs text-zinc-200 transition hover:border-zinc-700 hover:text-white"
              >
                <span>Token: {tokenData?.token ?? '------------'}</span>
                {copiedToken ? (
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-zinc-400" />
                )}
              </button>
            </div>

            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-emerald-500 transition-all duration-700 ease-linear"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-zinc-800 py-3.5 text-center text-xs text-zinc-500">
        15-second TOTP • QR is consumed when a session starts; up to 4 bottles
        per session
      </footer>
    </div>
  );
}

export default function BinDisplayPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-xs text-zinc-400">
          Loading kiosk...
        </div>
      }
    >
      <BinDisplayContent />
    </Suspense>
  );
}
