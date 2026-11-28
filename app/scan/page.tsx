'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Barcode,
  Camera,
  CheckCircle2,
  ChevronDown,
  Clock,
  Loader2,
  Navigation,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wallet,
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
  HotspotBin,
  VerifyDropoffRequest,
  VerifyDropoffResponse,
} from '@/lib/types';

type ScanStep = 1 | 2 | 3 | 4;

// Featured campus SKUs with Coca-Cola Original 50cl (5449000297280) first
const FEATURED_SKUS: BottleSKU[] = [
  BOTTLE_SKUS['5449000297280'],
  BOTTLE_SKUS['5449000000996'],
  BOTTLE_SKUS['6151100040119'],
  BOTTLE_SKUS['6154000002107'],
];

function ScanFlowContent() {
  const searchParams = useSearchParams();
  const initialBinParam = searchParams.get('binId')?.trim() || '';

  const [demoBypassGps, setDemoBypassGps] = useDemoBypassGps();
  const [bins, setBins] = useState<HotspotBin[]>(FUOYE_BINS);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(
    null,
  );

  // Flow step state
  const [step, setStep] = useState<ScanStep>(1);
  const [cameraOpen, setCameraOpen] = useState<boolean>(true);

  // Step 1: Bottle SKU
  const [manualBarcode, setManualBarcode] = useState<string>('');
  const [selectedSku, setSelectedSku] = useState<BottleSKU | null>(null);
  const [stepError, setStepError] = useState<string | null>(null);

  // Step 2: Bin QR
  const [selectedBinId, setSelectedBinId] = useState<string>(
    initialBinParam || FUOYE_BINS[0].id,
  );
  const [manualToken, setManualToken] = useState<string>('');
  const [lockedQr, setLockedQr] = useState<{
    binId: string;
    token: string;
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

  // Load dynamic bins
  useEffect(() => {
    let active = true;
    fetch('/api/bins', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<{ bins?: HotspotBin[] }>) : null))
      .then((data) => {
        if (!active || !data?.bins || data.bins.length === 0) return;
        const loaded = data.bins;
        setBins(loaded);
        setSelectedBinId((curr) =>
          loaded.some((b) => b.id === curr) ? curr : loaded[0].id,
        );
      })
      .catch(() => {
        // Keep FUOYE_BINS fallback
      });

    return () => {
      active = false;
    };
  }, []);

  // Track GPS when bypass is off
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
        // Handled cleanly at verification time if missing
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 10000 },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [demoBypassGps]);

  // Tick down cooldown seconds in Step 4 when rejected for COOLDOWN_ACTIVE
  useEffect(() => {
    if (step !== 4 || cooldownLeft <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setCooldownLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [step, cooldownLeft]);

  const lockSkuAndAdvance = useCallback((barcodeInput: string) => {
    const cleaned = barcodeInput.trim();
    const sku = getSkuByBarcode(cleaned);
    if (!sku) {
      setStepError(
        `Camera read "${cleaned || 'empty'}" — not a valid EAN-13 / UPC-A PET barcode.`,
      );
      return;
    }
    setStepError(null);
    setSelectedSku(sku);
    setCameraOpen(true);
    setStep(2);
  }, []);

  const handleQrDetected = useCallback(
    (rawText: string) => {
      try {
        const parsed = JSON.parse(rawText) as {
          binId?: unknown;
          token?: unknown;
        };
        const parsedBinId =
          typeof parsed.binId === 'string' ? parsed.binId.trim() : '';
        const parsedToken =
          typeof parsed.token === 'string'
            ? parsed.token.trim().toLowerCase()
            : '';

        if (!parsedBinId || !/^[0-9a-f]{12}$/.test(parsedToken)) {
          setStepError(
            'Scanned QR does not contain a valid ReDoSw bin session token.',
          );
          return;
        }

        setStepError(null);
        setSelectedBinId(parsedBinId);
        setLockedQr({ binId: parsedBinId, token: parsedToken });
        setStep(3);
      } catch {
        setStepError(
          'Unrecognized QR payload. Scan the live QR shown on /bin-display.',
        );
      }
    },
    [],
  );

  const handleManualQrSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedToken = manualToken.trim().toLowerCase();
    if (!selectedBinId) {
      setStepError('Select a bin station first.');
      return;
    }
    if (!/^[0-9a-f]{12}$/.test(cleanedToken)) {
      setStepError(
        'Enter the 12-character hex session token shown on the bin kiosk.',
      );
      return;
    }
    setStepError(null);
    setLockedQr({ binId: selectedBinId, token: cleanedToken });
    setStep(3);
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
    if (!selectedSku || !lockedQr || !photoPayload) {
      return;
    }

    setStepError(null);
    setIsSubmitting(true);

    const requestBody: VerifyDropoffRequest = {
      userId: DEMO_USER_ID,
      barcode: selectedSku.barcode,
      binId: lockedQr.binId,
      qrToken: lockedQr.token,
      demoBypassGps,
      ...(demoBypassGps
        ? {}
        : {
            userLat: coords?.lat,
            userLng: coords?.lng,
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
        err instanceof Error ? err.message : 'Network error verifying drop-off.';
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
    setCameraOpen(true);
    setSelectedSku(null);
    setManualBarcode('');
    setLockedQr(null);
    setManualToken('');
    setPhotoPayload(null);
    setVerifyResult(null);
    setCooldownLeft(0);
    setStepError(null);
  };

  const handleRetryFromFailure = () => {
    const code = verifyResult?.errorCode;
    setStepError(null);
    setVerifyResult(null);
    setCooldownLeft(0);

    if (code === 'QR_EXPIRED' || code === 'QR_REPLAYED') {
      setLockedQr(null);
      setManualToken('');
      setCameraOpen(true);
      setStep(2);
      return;
    }

    if (code === 'VISION_REJECTED' || code === 'VISION_ERROR') {
      setPhotoPayload(null);
      setStep(3);
      return;
    }

    if (code === 'INVALID_SKU') {
      setSelectedSku(null);
      setCameraOpen(true);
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
    <main className="mx-auto min-h-dvh max-w-md px-4 pb-24 pt-5">
      {/* Header */}
      <header className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-white">
            Guided Drop-Off
          </h1>
          <p className="text-xs text-zinc-400">
            Evidence-first verification in 3 steps
          </p>
        </div>

        <button
          type="button"
          onClick={() => setDemoBypassGps(!demoBypassGps)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
            demoBypassGps
              ? 'border-blue-500/40 bg-blue-500/15 text-blue-300'
              : coords
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-zinc-700 bg-zinc-900 text-zinc-300'
          }`}
        >
          {demoBypassGps ? (
            <>
              <ShieldCheck className="h-3.5 w-3.5" />
              GPS Bypass ON
            </>
          ) : (
            <>
              <Navigation className="h-3.5 w-3.5" />
              {coords ? 'GPS Locked' : 'GPS Pending'}
            </>
          )}
        </button>
      </header>

      {/* 3-Step Visual Progress Indicator */}
      <div className="mb-5 grid grid-cols-3 gap-2">
        {[
          { num: 1, label: '1. Bottle SKU' },
          { num: 2, label: '2. Bin QR' },
          { num: 3, label: '3. Photo' },
        ].map((item) => {
          const completed = step > item.num;
          const current = step === item.num;
          return (
            <div
              key={item.num}
              className={`rounded-xl border px-2.5 py-2 text-center text-[11px] font-semibold transition ${
                completed
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : current
                    ? 'border-blue-500/50 bg-blue-500/15 text-blue-300'
                    : 'border-zinc-800 bg-zinc-900/60 text-zinc-500'
              }`}
            >
              {item.label}
            </div>
          );
        })}
      </div>

      {/* Inline error banner */}
      {stepError && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-3 text-xs text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <span>{stepError}</span>
        </div>
      )}

      {/* Locked Step Summary Chips (visible in Steps 2 & 3) */}
      {(selectedSku || lockedQr) && step < 4 && (
        <div className="mb-4 space-y-2">
          {selectedSku && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
                  Bottle SKU Verified
                </p>
                <p className="truncate text-xs font-semibold text-white">
                  {selectedSku.brand} • {selectedSku.volumeMl}ml •{' '}
                  {selectedSku.weightGrams}g PET •{' '}
                  <span className="font-mono text-emerald-300">
                    +{selectedSku.points} pts
                  </span>
                </p>
                <p className="mt-0.5 truncate font-mono text-[10px] tabular-nums text-emerald-200/80">
                  Barcode read: {selectedSku.barcode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStep(1);
                  setCameraOpen(true);
                  setStepError(null);
                }}
                className="shrink-0 text-[11px] font-semibold text-zinc-300 underline-offset-2 hover:text-white hover:underline"
              >
                Change
              </button>
            </div>
          )}

          {lockedQr && step === 3 && (
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2.5 shadow-sm shadow-emerald-500/10">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                  Live Bin Session Locked
                </p>
                <p className="truncate font-mono text-xs font-semibold text-white">
                  {lockedQr.binId} • Token #{lockedQr.token.slice(0, 4)}...
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStep(2);
                  setCameraOpen(true);
                  setStepError(null);
                }}
                className="shrink-0 text-[11px] font-semibold text-zinc-200 underline-offset-2 hover:text-white hover:underline"
              >
                Rescan
              </button>
            </div>
          )}
        </div>
      )}

      {/* STEP 1: BOTTLE BARCODE */}
      {step === 1 && (
        <section className="space-y-4 rounded-3xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Barcode className="h-4 w-4 text-blue-400" />
              <h2 className="text-sm font-semibold text-white">
                Scan PET Bottle Barcode
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setCameraOpen((v) => !v)}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:text-white"
            >
              {cameraOpen ? 'Pause Camera' : 'Resume Camera'}
            </button>
          </div>

          <CameraScanner
            mode="barcode"
            active={step === 1 && cameraOpen}
            onDecode={lockSkuAndAdvance}
          />

          {/* Manual EAN/UPC Entry & Common Campus SKUs */}
          <div className="space-y-3 border-t border-zinc-800 pt-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Manual GS1 Barcode or Torn-Label Select
            </p>

            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={manualBarcode}
                onChange={(e) => setManualBarcode(e.target.value)}
                placeholder="12 or 13-digit EAN-13 / UPC-A barcode..."
                className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => lockSkuAndAdvance(manualBarcode)}
                className="rounded-xl bg-blue-500 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-blue-400"
              >
                Verify
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              {FEATURED_SKUS.map((sku) => (
                <button
                  key={sku.barcode}
                  type="button"
                  onClick={() => lockSkuAndAdvance(sku.barcode)}
                  className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950/80 px-3 py-2.5 text-left transition hover:border-emerald-500/40 hover:bg-zinc-950"
                >
                  <div>
                    <p className="text-xs font-semibold text-zinc-100">
                      {sku.brand}
                    </p>
                    <p className="font-mono text-[10px] text-zinc-400">
                      {sku.barcode} • {sku.weightGrams}g PET
                    </p>
                  </div>
                  <span className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 font-mono text-[11px] font-bold tabular-nums text-emerald-300">
                    +{sku.points} pts
                  </span>
                </button>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* STEP 2: ROTATING BIN QR */}
      {step === 2 && (
        <section className="space-y-4 rounded-3xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <QrCode className="h-4 w-4 text-emerald-400" />
              <h2 className="text-sm font-semibold text-white">
                Scan Live Bin Kiosk QR
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setCameraOpen((v) => !v)}
              className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-[11px] font-medium text-zinc-300 hover:text-white"
            >
              {cameraOpen ? 'Pause Camera' : 'Resume Camera'}
            </button>
          </div>

          <CameraScanner
            mode="qr"
            active={step === 2 && cameraOpen}
            onDecode={handleQrDetected}
          />

          {/* Manual Bin + Token Fallback */}
          <form
            onSubmit={handleManualQrSubmit}
            className="space-y-3 border-t border-zinc-800 pt-3"
          >
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
              Manual Token Fallback (Harsh Lighting)
            </p>

            <div className="relative">
              <select
                value={selectedBinId}
                onChange={(e) => setSelectedBinId(e.target.value)}
                className="w-full appearance-none rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 pr-8 text-xs font-medium text-zinc-100 outline-none focus:border-emerald-500"
              >
                {bins.map((bin) => (
                  <option key={bin.id} value={bin.id}>
                    {bin.id} — {bin.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-3 h-4 w-4 text-zinc-400" />
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="12-char kiosk token (e.g. a1b2c3d4e5f6)"
                className="flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs text-white placeholder-zinc-500 outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400"
              >
                Lock QR
              </button>
            </div>
          </form>
        </section>
      )}

      {/* STEP 3: DROP-OFF PHOTO & AUDIT SUBMISSION */}
      {step === 3 && (
        <section className="space-y-4 rounded-3xl border border-zinc-800 bg-zinc-900/70 p-4">
          <div>
            <h2 className="text-sm font-semibold text-white">
              Snap Drop-Off Proof Photo
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Show the empty/crushed bottle going into{' '}
              <span className="text-zinc-200">{lockedBinName}</span>.
            </p>
          </div>

          {!photoPayload ? (
            <div className="space-y-2.5">
              <label className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-zinc-700 bg-zinc-950/80 px-5 py-9 text-center transition hover:border-emerald-500/60 hover:bg-zinc-950">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-400">
                  {isCompressing ? (
                    <Loader2 className="h-7 w-7 animate-spin" />
                  ) : (
                    <Camera className="h-7 w-7" />
                  )}
                </div>
                <div>
                  <p className="text-sm font-semibold text-white">
                    {isCompressing
                      ? 'Compressing photo...'
                      : 'Tap to Capture Drop-Off Photo'}
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">
                    Opens rear camera &amp; compresses to ~100–200KB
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

              <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-950 py-2.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white">
                <span>Or choose photo from device / laptop</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handlePhotoChange}
                  className="sr-only"
                />
              </label>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={photoPayload.dataUrl}
                  alt="Drop-off evidence preview"
                  className="max-h-64 w-full object-cover"
                />
                <span className="absolute bottom-2.5 right-2.5 rounded-full border border-zinc-700 bg-zinc-950/85 px-2.5 py-1 font-mono text-[10px] font-semibold tabular-nums text-zinc-200 backdrop-blur-md">
                  JPEG • ~{photoPayload.sizeKb}KB
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="cursor-pointer rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs font-semibold text-zinc-300 transition hover:text-white">
                  Retake Photo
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
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-emerald-400 to-blue-500 px-4 py-2.5 text-xs font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:brightness-110 disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Auditing with Gemma 4...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Verify Drop-Off with Gemma 4
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* STEP 4: VERIFICATION RESULT CARD */}
      {step === 4 && verifyResult && (
        <section
          className={`space-y-4 rounded-3xl border p-5 ${
            verifyResult.approved
              ? 'border-emerald-500/40 bg-emerald-500/10'
              : 'border-rose-500/40 bg-rose-500/10'
          }`}
        >
          {verifyResult.approved ? (
            <>
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500 text-zinc-950">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
                <div>
                  <span className="rounded-full border border-emerald-500/40 bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                    Drop-Off Verified
                  </span>
                  <h2 className="mt-1 font-mono text-2xl font-bold tabular-nums text-white">
                    +{verifyResult.pointsAwarded} pts
                  </h2>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-zinc-200">
                {verifyResult.message}
              </p>

              <div className="flex items-center justify-between rounded-2xl border border-emerald-500/25 bg-zinc-950/80 px-3.5 py-2.5 text-xs">
                <span className="text-zinc-400">Updated Wallet Balance</span>
                <span className="font-mono text-base font-bold tabular-nums text-emerald-300">
                  {verifyResult.newBalance} pts
                </span>
              </div>

              {verifyResult.visionAudit && (
                <VisionAuditChecklist
                  audit={verifyResult.visionAudit}
                  variant="approved"
                />
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <Link
                  href="/wallet"
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400"
                >
                  <Wallet className="h-4 w-4" />
                  View Wallet
                </Link>
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-xs font-semibold text-white transition hover:border-zinc-600"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Recycle Another
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-500/20 text-rose-400">
                    <AlertTriangle className="h-6 w-6" />
                  </div>
                  <div>
                    <span className="rounded-md border border-rose-500/40 bg-rose-500/20 px-2 py-0.5 font-mono text-[11px] font-bold text-rose-300">
                      {verifyResult.errorCode || 'VERIFICATION_FAILED'}
                    </span>
                    <h2 className="mt-1 text-base font-bold text-white">
                      Drop-Off Rejected
                    </h2>
                  </div>
                </div>
              </div>

              <p className="text-xs leading-relaxed text-rose-100">
                {verifyResult.message}
              </p>

              {cooldownLeft > 0 && (
                <div className="flex items-center justify-between rounded-2xl border border-rose-500/30 bg-zinc-950/80 px-3.5 py-2.5 text-xs">
                  <span className="flex items-center gap-1.5 text-zinc-300">
                    <Clock className="h-4 w-4 text-rose-400" />
                    Cooldown remaining
                  </span>
                  <span className="font-mono text-base font-bold tabular-nums text-rose-300">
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

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleRetryFromFailure}
                  className="flex items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-rose-400"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-4 py-2.5 text-xs font-semibold text-zinc-200 transition hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Start Over
                </button>
              </div>
            </>
          )}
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
          Loading ReDoSw scanner...
        </div>
      }
    >
      <ScanFlowContent />
    </Suspense>
  );
}
