'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronDown,
  Clock,
  Loader2,
  Navigation,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { CameraScanner } from '@/components/CameraScanner';
import { VisionAuditChecklist } from '@/components/VisionAuditChecklist';
import {
  DEMO_USER_ID,
  compressImageToJpeg,
  useDemoBypassGps,
} from '@/components/client-utils';
import { BOTTLE_SKUS, FUOYE_BINS, getSkuByBarcode } from '@/lib/catalog';
import type {
  BottleSKU,
  DropoffSessionSummary,
  HotspotBin,
  VerifyDropoffRequest,
  VerifyDropoffResponse,
} from '@/lib/types';

type ScanStep = 1 | 2 | 3 | 4 | 5;

const COMMON_CAMPUS_SKUS: BottleSKU[] = [
  BOTTLE_SKUS['5449000297280'],
  BOTTLE_SKUS['5449000000996'],
  BOTTLE_SKUS['6151100040119'],
  BOTTLE_SKUS['6154000082000'],
].filter((sku): sku is BottleSKU => Boolean(sku && sku.brand));

function parseBinQrPayload(
  rawText: string,
):
  | { ok: true; binId: string; token: string }
  | { ok: false; error: string } {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'Decoded string was empty.' };
  }

  // 1. Try JSON format: {"binId":"BIN-FUOYE-01","token":"a1b2c3d4e5f6"}
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        binId?: unknown;
        token?: unknown;
      };
      const binId =
        typeof parsed.binId === 'string' ? parsed.binId.trim() : '';
      const token =
        typeof parsed.token === 'string'
          ? parsed.token.trim().toLowerCase()
          : '';

      if (!binId) {
        return { ok: false, error: 'JSON QR is missing "binId".' };
      }
      if (!/^[0-9a-f]{12}$/.test(token)) {
        return {
          ok: false,
          error: `JSON "token" must be 12 hex chars (got "${token || 'empty'}").`,
        };
      }
      return { ok: true, binId, token };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Malformed JSON';
      return { ok: false, error: `JSON parse error: ${msg}` };
    }
  }

  // 2. Try URL or query-string format: ?binId=BIN-FUOYE-01&token=a1b2c3d4e5f6
  try {
    const url =
      trimmed.startsWith('http://') || trimmed.startsWith('https://')
        ? new URL(trimmed)
        : new URL(
            trimmed.startsWith('?')
              ? `https://redosw.local/${trimmed}`
              : `https://redosw.local/?${trimmed}`,
          );

    const qBinId = url.searchParams.get('binId')?.trim() || '';
    const qToken = (
      url.searchParams.get('token') ||
      url.searchParams.get('qrToken') ||
      ''
    )
      .trim()
      .toLowerCase();

    if (qBinId && /^[0-9a-f]{12}$/.test(qToken)) {
      return { ok: true, binId: qBinId, token: qToken };
    }
  } catch {
    // Fall through to detailed format error
  }

  return {
    ok: false,
    error:
      'QR payload did not match {"binId","token"} JSON or ?binId=...&token=... query format.',
  };
}

function ScanFlowContent() {
  const searchParams = useSearchParams();
  const initialBinParam = searchParams.get('binId')?.trim() || '';

  const [demoBypassGps, setDemoBypassGps] = useDemoBypassGps();
  const [bins, setBins] = useState<HotspotBin[]>(FUOYE_BINS);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );

  const [step, setStep] = useState<ScanStep>(1);

  // Step 1: Bottle SKU
  const [manualBarcode, setManualBarcode] = useState<string>('');
  const [selectedSku, setSelectedSku] = useState<BottleSKU | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);
  const [isLookingUpSku, setIsLookingUpSku] = useState(false);

  // Step 2: Bin QR + visible decoder telemetry
  const [selectedBinId, setSelectedBinId] = useState<string>(
    initialBinParam || FUOYE_BINS[0].id,
  );
  const [manualToken, setManualToken] = useState<string>('');
  const [lockedQr, setLockedQr] = useState<{
    binId: string;
    token: string;
  } | null>(null);
  const [qrDecodeLog, setQrDecodeLog] = useState<{
    raw: string;
    ok: boolean;
    detail: string;
  } | null>(null);

  // Step 3: Photo capture & upload
  const [photoPayload, setPhotoPayload] = useState<{
    dataUrl: string;
    base64: string;
    mimeType: string;
    sizeKb: number;
  } | null>(null);
  const [isCompressing, setIsCompressing] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);

  // Step 4: Verification result & live cooldown countdown
  const [verifyResult, setVerifyResult] =
    useState<VerifyDropoffResponse | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState<number>(0);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<number | null>(null);
  const [sessionMaxBottles, setSessionMaxBottles] = useState<number>(0);
  const [isStartingSession, setIsStartingSession] = useState<boolean>(false);
  const [sessionSummary, setSessionSummary] =
    useState<DropoffSessionSummary | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/bins', { cache: 'no-store' })
      .then((res) =>
        res.ok ? (res.json() as Promise<{ bins?: HotspotBin[] }>) : null,
      )
      .then((data) => {
        if (!active || !data?.bins || data.bins.length === 0) return;
        const loaded = data.bins;
        setBins(loaded);
        setSelectedBinId((curr) =>
          loaded.some((b) => b.id === curr) ? curr : loaded[0].id,
        );
      })
      .catch(() => {
        // Retain fallback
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
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
      },
      () => {
        // Handled cleanly at submit if missing
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [demoBypassGps]);

  useEffect(() => {
    if (step !== 4 || cooldownLeft <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setCooldownLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [step, cooldownLeft]);

  const lockSkuAndAdvance = useCallback(async (barcodeInput: string) => {
    if (isLookingUpSku) return;

    const cleaned = barcodeInput.trim();
    const fallbackSku = getSkuByBarcode(cleaned);
    if (!fallbackSku) {
      setStepError(
        `Read "${cleaned || 'empty'}" — not a valid GS1 bottle barcode.`,
      );
      return;
    }

    setStepError(null);
    setIsLookingUpSku(true);
    try {
      const response = await fetch(
        `/api/sku?barcode=${encodeURIComponent(cleaned)}`,
        { cache: 'no-store' },
      );
      if (!response.ok) {
        throw new Error(`SKU lookup returned HTTP ${response.status}.`);
      }

      const data = (await response.json()) as { sku?: BottleSKU };
      if (!data.sku) {
        throw new Error('SKU lookup did not return a bottle record.');
      }
      setSelectedSku(data.sku);
    } catch {
      setSelectedSku(fallbackSku);
    } finally {
      setIsLookingUpSku(false);
    }
    setStep(sessionId ? 3 : 2);
  }, [isLookingUpSku, sessionId]);

  const handleQrDetected = useCallback((rawText: string) => {
    console.info('[ReDoSw QR Decoded]:', rawText);
    const parsed = parseBinQrPayload(rawText);

    if (!parsed.ok) {
      setQrDecodeLog({
        raw: rawText,
        ok: false,
        detail: parsed.error,
      });
      setStepError(parsed.error);
      return;
    }

    setQrDecodeLog({
      raw: rawText,
      ok: true,
      detail: `Matched ${parsed.binId} (#${parsed.token.slice(0, 6)}...)`,
    });
    setStepError(null);
    setSelectedBinId(parsed.binId);
    setLockedQr({ binId: parsed.binId, token: parsed.token });
    setStep(3);
  }, []);

  const handleManualQrSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedToken = manualToken.trim().toLowerCase().replace(/^#/, '');
    if (!selectedBinId) {
      setStepError('Select a bin station first.');
      return;
    }
    if (!/^[0-9a-f]{12}$/.test(cleanedToken)) {
      setStepError(
        'Enter the exact 12-character hex token displayed on the kiosk screen.',
      );
      return;
    }
    setStepError(null);
    setQrDecodeLog({
      raw: `${selectedBinId}:${cleanedToken}`,
      ok: true,
      detail: 'Manual token locked',
    });
    setLockedQr({ binId: selectedBinId, token: cleanedToken });
    setStep(3);
  };

  const handleStartSession = async () => {
    if (!lockedQr || sessionId) return;
    setStepError(null);
    setIsStartingSession(true);
    try {
      const response = await fetch('/api/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: DEMO_USER_ID,
          binId: lockedQr.binId,
          qrToken: lockedQr.token,
          demoBypassGps,
          ...(demoBypassGps
            ? {}
            : {
                userLat: coords?.lat,
                userLng: coords?.lng,
              }),
        }),
      });
      const data = (await response.json()) as {
        success?: boolean;
        sessionId?: string;
        expiresAt?: number;
        maxBottles?: number;
        cooldownSecondsRemaining?: number;
        message?: string;
      };
      if (!response.ok || !data.success || !data.sessionId) {
        throw new Error(data.message || `Session start failed (HTTP ${response.status}).`);
      }

      setSessionId(data.sessionId);
      setSessionExpiresAt(data.expiresAt ?? null);
      setSessionMaxBottles(data.maxBottles ?? 0);
      setCooldownLeft(data.cooldownSecondsRemaining ?? 0);
    } catch (err) {
      setStepError(
        err instanceof Error ? err.message : 'Unable to start bottle session.',
      );
    } finally {
      setIsStartingSession(false);
    }
  };

  const handleFinishSession = async () => {
    if (!sessionId) return;
    setStepError(null);
    try {
      const response = await fetch('/api/session/end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      const data = (await response.json()) as {
        success?: boolean;
        summary?: DropoffSessionSummary;
        message?: string;
      };
      if (!response.ok || !data.success || !data.summary) {
        throw new Error(data.message || `Unable to finish session (HTTP ${response.status}).`);
      }
      setSessionSummary(data.summary);
      setSessionId(null);
      setSessionExpiresAt(null);
      setSessionMaxBottles(0);
      setStep(5);
    } catch (err) {
      setStepError(
        err instanceof Error ? err.message : 'Unable to finish bottle session.',
      );
    }
  };

  const handleAddAnotherBottle = () => {
    setStep(1);
    setSelectedSku(null);
    setManualBarcode('');
    setPhotoPayload(null);
    setVerifyResult(null);
    setStepError(null);
  };

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setStepError(null);
    setIsCompressing(true);
    try {
      const compressed = await compressImageToJpeg(file, 1024, 0.8);
      setPhotoPayload(compressed);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to process photo.';
      setStepError(msg);
    } finally {
      setIsCompressing(false);
    }
  };

  const handleVerifyDropoff = async () => {
    if (!selectedSku || (!lockedQr && !sessionId) || !photoPayload) {
      return;
    }

    setStepError(null);
    setIsSubmitting(true);

    const requestBody: VerifyDropoffRequest = {
      barcode: selectedSku.barcode,
      ...(sessionId
        ? { sessionId }
        : {
            userId: DEMO_USER_ID,
            binId: lockedQr?.binId,
            qrToken: lockedQr?.token,
            demoBypassGps,
            ...(demoBypassGps
              ? {}
              : {
                  userLat: coords?.lat,
                  userLng: coords?.lng,
                }),
          }),
      imageBase64: photoPayload.base64,
      mimeType: photoPayload.mimeType,
    };

    try {
      const res = await fetch('/api/dropoff/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(requestBody),
      });

      const data = (await res.json()) as VerifyDropoffResponse;
      setVerifyResult(data);
      setCooldownLeft(
        !data.approved && data.cooldownSecondsRemaining
          ? data.cooldownSecondsRemaining
          : 0,
      );
      setStep(4);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Network error verifying drop-off.';
      setVerifyResult({
        approved: false,
        errorCode: 'VISION_ERROR',
        message: msg,
        pointsAwarded: 0,
        newBalance: 0,
      });
      setCooldownLeft(0);
      setStep(4);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetAll = () => {
    setStep(1);
    setSelectedSku(null);
    setManualBarcode('');
    setLockedQr(null);
    setManualToken('');
    setQrDecodeLog(null);
    setPhotoPayload(null);
    setVerifyResult(null);
    setCooldownLeft(0);
    setStepError(null);
    setSessionSummary(null);
    setSessionId(null);
    setSessionExpiresAt(null);
    setSessionMaxBottles(0);
  };

  const handleRetryFromFailure = () => {
    const code = verifyResult?.errorCode;
    setStepError(null);
    setVerifyResult(null);
    setCooldownLeft(0);

    if (code === 'QR_EXPIRED' || code === 'QR_REPLAYED') {
      setLockedQr(null);
      setManualToken('');
      setStep(2);
      return;
    }

    if (code === 'SESSION_EXPIRED') {
      setSessionId(null);
      setSessionExpiresAt(null);
      setLockedQr(null);
      setStep(2);
      return;
    }

    if (
      code === 'VISION_REJECTED' ||
      code === 'VISION_ERROR' ||
      code === 'DUPLICATE_PHOTO'
    ) {
      setPhotoPayload(null);
      setStep(3);
      return;
    }

    if (code === 'INVALID_SKU') {
      setSelectedSku(null);
      setStep(1);
      return;
    }

    setStep(3);
  };

  const lockedBinName = useMemo(() => {
    const id = lockedQr?.binId || selectedBinId;
    return bins.find((b) => b.id === id)?.name || id;
  }, [bins, lockedQr, selectedBinId]);

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 pb-24 pt-4">
      {/* Header */}
      <header className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-white">
            Record Bottle Drop-Off
          </h1>
          <p className="text-xs text-zinc-400">{lockedBinName}</p>
        </div>

        <button
          type="button"
          onClick={() => setDemoBypassGps(!demoBypassGps)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
            demoBypassGps
              ? 'border-blue-500/40 bg-blue-500/10 text-blue-300'
              : coords
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-zinc-800 bg-zinc-900 text-zinc-400'
          }`}
        >
          <Navigation className="h-3 w-3" />
          {demoBypassGps
            ? 'GPS Bypass: ON'
            : coords
              ? 'GPS Ready'
              : 'GPS Pending'}
        </button>
      </header>

      {/* 3-Step Bar */}
      <div className="mb-4 grid grid-cols-3 gap-1.5">
        {[
          { num: 1, label: '1. Bottle' },
          { num: 2, label: '2. Bin QR' },
          { num: 3, label: '3. Photo' },
        ].map((item) => {
          const completed = step > item.num;
          const current = step === item.num;
          return (
            <div
              key={item.num}
              className={`rounded-lg border px-2.5 py-1.5 text-center text-xs font-medium ${
                completed
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  : current
                    ? 'border-zinc-600 bg-zinc-900 text-white'
                    : 'border-zinc-800/80 bg-zinc-950 text-zinc-500'
              }`}
            >
              {item.label}
            </div>
          );
        })}
      </div>

      {/* Error Banner */}
      {stepError && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span className="break-words">{stepError}</span>
        </div>
      )}

      {/* Raw QR Decoder Feedback Toast/Banner */}
      {qrDecodeLog && step <= 3 && (
        <div
          className={`mb-3 rounded-xl border px-3 py-2 font-mono text-[11px] ${
            qrDecodeLog.ok
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
          }`}
        >
          <p className="truncate">Decoded: {qrDecodeLog.raw}</p>
          <p className="mt-0.5 text-[10px] opacity-85">{qrDecodeLog.detail}</p>
        </div>
      )}

      {/* Locked Step Summary Rows */}
      {(selectedSku || lockedQr) && step < 4 && (
        <div className="mb-4 divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900/50">
          {selectedSku && (
            <div className="flex items-center justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-white">
                  {selectedSku.brand} · {selectedSku.volumeMl}ml ·{' '}
                  {selectedSku.weightGrams}g PET ·{' '}
                  <span className="font-mono text-emerald-400">
                    +{selectedSku.points} pts
                  </span>
                </p>
                <p className="truncate font-mono text-[10px] tabular-nums text-zinc-400">
                  Barcode read: {selectedSku.barcode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setStepError(null);
                }}
                className="shrink-0 text-xs text-zinc-400 hover:text-white"
              >
                Edit
              </button>
            </div>
          )}

          {lockedQr && step === 3 && (
            <div className="flex items-center justify-between gap-2 px-3 py-2.5">
              <div className="min-w-0">
                <p className="truncate font-mono text-xs text-emerald-300">
                  {lockedQr.binId} · #{lockedQr.token.slice(0, 6)}...
                </p>
                {sessionId && (
                  <p className="mt-0.5 text-[10px] text-emerald-400">
                    Session active · up to {sessionMaxBottles} bottles
                  </p>
                )}
              </div>
              {!sessionId && (
                <button
                  type="button"
                  onClick={() => {
                    setStep(2);
                    setStepError(null);
                  }}
                  className="shrink-0 text-xs text-zinc-400 hover:text-white"
                >
                  Rescan
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* STEP 1: BOTTLE BARCODE */}
      {step === 1 && (
        <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
          <div>
            <h2 className="text-sm font-medium text-white">
              Step 1: Bottle Barcode
            </h2>
            <p className="text-xs text-zinc-400">
              Scan the EAN-13 / UPC-A barcode on the label or enter digits below.
            </p>
          </div>

          <CameraScanner
            key={step}
            mode="barcode"
            active={step === 1 && !isLookingUpSku}
            onDecode={lockSkuAndAdvance}
          />
          {isLookingUpSku && (
            <p className="text-[11px] text-emerald-300">
              Looking up bottle details...
            </p>
          )}

          <div className="space-y-3 border-t border-zinc-800 pt-3">
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={manualBarcode}
                onChange={(e) => setManualBarcode(e.target.value)}
                placeholder="8, 12, or 13-digit barcode..."
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                disabled={isLookingUpSku}
                onClick={() => void lockSkuAndAdvance(manualBarcode)}
                className="rounded-lg bg-zinc-100 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-white"
              >
                {isLookingUpSku ? 'Looking up...' : 'Use Code'}
              </button>
            </div>

            <div>
              <p className="mb-1.5 text-[11px] text-zinc-400">
                Torn or missing label? Pick bottle size:
              </p>
              <div className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950">
                {COMMON_CAMPUS_SKUS.filter((sku) => Boolean(sku?.brand)).map((sku) => (
                  <button
                    key={sku.barcode}
                    type="button"
                    onClick={() => lockSkuAndAdvance(sku.barcode)}
                    className="flex w-full items-center justify-between px-3 py-2.5 text-left transition hover:bg-zinc-900"
                  >
                    <div>
                      <p className="text-xs font-medium text-zinc-100">
                        {sku.brand}
                      </p>
                      <p className="font-mono text-[10px] text-zinc-500">
                        {sku.barcode} · {sku.volumeMl}ml · {sku.weightGrams}g
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-emerald-400">
                      +{sku.points} pts
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* STEP 2: BIN QR */}
      {step === 2 && (
        <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
          <div>
            <h2 className="text-sm font-medium text-white">
              Step 2: Bin Kiosk QR
            </h2>
            <p className="text-xs text-zinc-400">
              Point at the rotating QR on the bin screen, or paste the 12-char
              token.
            </p>
          </div>

          <CameraScanner
            key={step}
            mode="qr"
            active={step === 2}
            onDecode={handleQrDetected}
          />

          <form
            onSubmit={handleManualQrSubmit}
            className="space-y-2.5 border-t border-zinc-800 pt-3"
          >
            <p className="text-[11px] text-zinc-400">
              Or enter station &amp; 12-char token manually:
            </p>

            <div className="relative">
              <select
                value={selectedBinId}
                onChange={(e) => setSelectedBinId(e.target.value)}
                className="w-full appearance-none rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 pr-8 text-xs text-zinc-100 outline-none focus:border-emerald-500"
              >
                {bins.map((bin) => (
                  <option key={bin.id} value={bin.id}>
                    {bin.id} — {bin.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-2.5 h-4 w-4 text-zinc-500" />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="12-char token from kiosk..."
                className="flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
              >
                Confirm
              </button>
            </div>
          </form>
        </section>
      )}

      {/* STEP 3: DROP-OFF PHOTO */}
      {step === 3 && (
        <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/40 p-4">
          <div>
            <h2 className="text-sm font-medium text-white">
              Step 3: Drop-Off Photo
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Make sure both the empty bottle and the bin opening are clearly in
              frame.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-2.5 text-[11px] text-zinc-300">
            <div>1. Bottle uncapped / drained</div>
            <div>2. Held at or inside bin</div>
          </div>

          {sessionId ? (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5">
              <p className="text-[11px] leading-relaxed text-emerald-200">
                Session active. Each bottle still needs its own barcode and
                live photo; session expires after inactivity or 5 minutes.
                {sessionExpiresAt &&
                  ` Idle expiry ${new Date(sessionExpiresAt).toLocaleTimeString()}.`}
              </p>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => void handleFinishSession()}
                className="shrink-0 rounded-lg border border-emerald-500/40 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/10"
              >
                Finish
              </button>
            </div>
          ) : lockedQr ? (
            <button
              type="button"
              disabled={isStartingSession}
              onClick={() => void handleStartSession()}
              className="w-full rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2.5 text-left text-xs text-emerald-200 hover:bg-emerald-500/10 disabled:opacity-60"
            >
              {isStartingSession
                ? 'Starting session...'
                : 'Optional: Start a multi-bottle session (up to 4 bottles)'}
            </button>
          ) : null}

          {!photoPayload ? (
            <div className="space-y-2">
              <label className="flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-zinc-700 bg-zinc-950 px-5 py-8 text-center transition hover:border-emerald-500/60">
                {isCompressing ? (
                  <Loader2 className="h-6 w-6 animate-spin text-emerald-400" />
                ) : (
                  <Camera className="h-6 w-6 text-emerald-400" />
                )}
                <div>
                  <p className="text-xs font-semibold text-white">
                    {isCompressing ? 'Compressing photo...' : 'Take Photo'}
                  </p>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Compressed client-side (~120KB JPEG)
                  </p>
                </div>
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
              </label>

              {demoBypassGps && (
                <label className="flex w-full cursor-pointer items-center justify-center rounded-lg border border-zinc-800 bg-zinc-950 py-2 text-xs text-zinc-300 transition hover:border-zinc-700 hover:text-white">
                  <span>Demo Upload</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoChange}
                    className="sr-only"
                  />
                </label>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoPayload.dataUrl}
                  alt="Drop-off preview"
                  className="max-h-60 w-full object-cover"
                />
                <span className="absolute bottom-2 right-2 rounded border border-zinc-800 bg-zinc-950/90 px-2 py-0.5 font-mono text-[10px] tabular-nums text-zinc-300">
                  {photoPayload.sizeKb} KB
                </span>
              </div>

              <div className="flex items-center gap-2">
                <label className="cursor-pointer rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2.5 text-xs font-medium text-zinc-300 hover:text-white">
                  Retake
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handlePhotoChange}
                    className="sr-only"
                  />
                </label>

                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => void handleVerifyDropoff()}
                  className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Verifying photo...
                    </>
                  ) : (
                    'Submit Drop-Off'
                  )}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* STEP 4: VERIFICATION RESULT */}
      {step === 4 && verifyResult && (
        <section
          className={`space-y-4 rounded-2xl border p-4 ${
            verifyResult.approved
              ? 'border-emerald-500/40 bg-zinc-900/60'
              : 'border-rose-500/40 bg-zinc-900/60'
          }`}
        >
          {verifyResult.approved ? (
            <>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500 text-zinc-950">
                    <Check className="h-5 w-5 stroke-[2.5]" />
                  </div>
                  <div>
                    <p className="text-xs text-emerald-400">Approved</p>
                    <h2 className="font-mono text-xl font-bold tabular-nums text-white">
                      +{verifyResult.pointsAwarded} pts
                    </h2>
                  </div>
                </div>

                <div className="text-right">
                  <p className="text-[11px] text-zinc-400">New balance</p>
                  <p className="font-mono text-sm font-semibold tabular-nums text-white">
                    {verifyResult.newBalance} pts
                  </p>
                </div>
              </div>

              <p className="text-xs text-zinc-300">{verifyResult.message}</p>

              {verifyResult.visionAudit && (
                <VisionAuditChecklist
                  audit={verifyResult.visionAudit}
                  variant="approved"
                />
              )}

              {verifyResult.sessionProgress ? (
                <>
                  <p className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-300">
                    Session: {verifyResult.sessionProgress.bottlesAccepted}/
                    {sessionMaxBottles || verifyResult.sessionProgress.bottlesAccepted}{' '}
                    bottles · {verifyResult.sessionProgress.pointsEarned} pts ·{' '}
                    {verifyResult.sessionProgress.gramsEarned}g
                  </p>
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={verifyResult.sessionProgress.bottlesRemaining <= 0}
                      onClick={handleAddAnotherBottle}
                      className="flex items-center justify-center rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      Add another bottle
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleFinishSession()}
                      className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-900"
                    >
                      Finish session
                    </button>
                  </div>
                </>
              ) : (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Link
                    href="/wallet"
                    className="flex items-center justify-center rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
                  >
                    Open Wallet
                  </Link>
                  <button
                    type="button"
                    onClick={handleResetAll}
                    className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-900"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Next Bottle
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-rose-300">
                    {verifyResult.errorCode || 'REJECTED'}
                  </span>
                  <h2 className="mt-1.5 text-sm font-semibold text-white">
                    {verifyResult.errorCode === 'DUPLICATE_PHOTO'
                      ? 'Duplicate photo blocked'
                      : 'Drop-off not approved'}
                  </h2>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-zinc-300">
                {verifyResult.message}
              </p>

              {cooldownLeft > 0 && (
                <div className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs">
                  <span className="flex items-center gap-1.5 text-zinc-400">
                    <Clock className="h-3.5 w-3.5 text-rose-400" />
                    Cooldown remaining
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-rose-300">
                    {cooldownLeft}s
                  </span>
                </div>
              )}

              {verifyResult.visionAudit && (
                <VisionAuditChecklist
                  audit={verifyResult.visionAudit}
                  variant="rejected"
                />
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleRetryFromFailure}
                  className="flex items-center justify-center gap-1.5 rounded-lg bg-zinc-100 px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-white"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={() =>
                    sessionId ? void handleFinishSession() : handleResetAll()
                  }
                  className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-medium text-zinc-300 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {sessionId ? 'Finish Session' : 'Start Over'}
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {step === 5 && sessionSummary && (
        <section className="space-y-4 rounded-2xl border border-emerald-500/40 bg-zinc-900/60 p-5 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500 text-zinc-950">
            <Check className="h-5 w-5 stroke-[2.5]" />
          </div>
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-emerald-400">
              Session complete
            </p>
            <h2 className="mt-1 text-lg font-semibold text-white">
              Drop-off summary
            </h2>
          </div>
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-zinc-800 bg-zinc-950 p-3">
            <div>
              <p className="font-mono text-lg font-bold text-white">
                {sessionSummary.bottles}
              </p>
              <p className="text-[10px] text-zinc-500">bottles</p>
            </div>
            <div>
              <p className="font-mono text-lg font-bold text-emerald-300">
                {sessionSummary.points}
              </p>
              <p className="text-[10px] text-zinc-500">points</p>
            </div>
            <div>
              <p className="font-mono text-lg font-bold text-white">
                {sessionSummary.grams}g
              </p>
              <p className="text-[10px] text-zinc-500">recycled</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Link
              href="/wallet"
              className="flex items-center justify-center rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              Open Wallet
            </Link>
            <button
              type="button"
              onClick={handleResetAll}
              className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-2.5 text-xs font-medium text-zinc-200 hover:bg-zinc-900"
            >
              New drop-off
            </button>
          </div>
        </section>
      )}
    </main>
  );
}

export default function ScanPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto flex min-h-dvh max-w-md items-center justify-center px-4 text-xs text-zinc-400">
          Loading scanner...
        </div>
      }
    >
      <ScanFlowContent />
    </Suspense>
  );
}
