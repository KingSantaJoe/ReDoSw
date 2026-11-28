'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ImageUp,
  Loader2,
  RefreshCw,
  Square,
  SwitchCamera,
} from 'lucide-react';
import { isValidGs1Barcode } from '@/lib/catalog';

interface CameraScannerProps {
  mode: 'barcode' | 'qr';
  active: boolean;
  onDecode: (decodedText: string) => void;
}

/* ---------- Minimal typings for the native Shape Detection API ---------- */
interface DetectedBarcodeLike {
  rawValue: string;
  format: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcodeLike[]>;
}
interface BarcodeDetectorCtor {
  new (opts?: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

type ZxingDecodeFn = (canvas: HTMLCanvasElement) => string | null;

const SCAN_INTERVAL_MS = 120;
const BARCODE_CONFIRM_WINDOW_MS = 1500;
const MAX_FRAME_WIDTH = 1280;

function formatExactError(err: unknown): string {
  if (err instanceof Error) {
    const name = err.name || 'Error';
    const message = err.message || 'Unknown failure';
    return message.startsWith(name) ? message : `${name}: ${message}`;
  }
  if (typeof err === 'string' && err.trim()) return err.trim();
  return 'CameraError: Unknown failure opening video stream';
}

/** Native BarcodeDetector (Android Chrome, some desktop Chromium). Returns null if unsupported. */
async function createNativeDetector(
  mode: 'barcode' | 'qr',
): Promise<BarcodeDetectorLike | null> {
  if (typeof window === 'undefined') return null;
  const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor })
    .BarcodeDetector;
  if (!Ctor) return null;

  const wanted = mode === 'qr' ? ['qr_code'] : ['ean_13', 'upc_a'];
  try {
    const supported = Ctor.getSupportedFormats
      ? await Ctor.getSupportedFormats()
      : wanted;
    const formats = wanted.filter((f) => supported.includes(f));
    if (formats.length === 0) return null;
    return new Ctor({ formats });
  } catch {
    return null;
  }
}

/** ZXing fallback decoder working on grayscale canvas pixels (TRY_HARDER enabled). */
async function createZxingDecoder(
  mode: 'barcode' | 'qr',
): Promise<ZxingDecodeFn> {
  const zx = await import('@zxing/library');
  const reader = new zx.MultiFormatReader();
  const hints = new Map<number, unknown>();
  hints.set(
    zx.DecodeHintType.POSSIBLE_FORMATS,
    mode === 'qr'
      ? [zx.BarcodeFormat.QR_CODE]
      : [zx.BarcodeFormat.EAN_13, zx.BarcodeFormat.UPC_A],
  );
  hints.set(zx.DecodeHintType.TRY_HARDER, true);
  reader.setHints(hints as Map<never, unknown>);

  return (canvas: HTMLCanvasElement) => {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const { width, height } = canvas;
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const luminance = new Uint8ClampedArray(width * height);
    for (let i = 0, p = 0; i < rgba.length; i += 4, p++) {
      luminance[p] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
    }
    try {
      const source = new zx.RGBLuminanceSource(luminance, width, height);
      const bitmap = new zx.BinaryBitmap(new zx.HybridBinarizer(source));
      const result = reader.decodeWithState(bitmap);
      return result.getText();
    } catch {
      return null;
    } finally {
      reader.reset();
    }
  };
}

function drawToCanvas(
  source: HTMLVideoElement | HTMLImageElement,
  canvas: HTMLCanvasElement,
  srcWidth: number,
  srcHeight: number,
  rotate90 = false,
) {
  const scale = Math.min(1, MAX_FRAME_WIDTH / Math.max(srcWidth, srcHeight));
  const w = Math.max(1, Math.round(srcWidth * scale));
  const h = Math.max(1, Math.round(srcHeight * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;

  if (rotate90) {
    canvas.width = h;
    canvas.height = w;
    ctx.save();
    ctx.translate(h / 2, w / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(source, -w / 2, -h / 2, w, h);
    ctx.restore();
  } else {
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(source, 0, 0, w, h);
  }
}

export function CameraScanner({ mode, active, onDecode }: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const loopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runIdRef = useRef<number>(0);

  const onDecodeRef = useRef(onDecode);
  useEffect(() => {
    onDecodeRef.current = onDecode;
  }, [onDecode]);

  const [isSecure, setIsSecure] = useState<boolean | null>(null);
  const [permissionState, setPermissionState] = useState<string>('checking');
  const [engine, setEngine] = useState<string>('—');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment',
  );
  const [cameraStatus, setCameraStatus] = useState<
    'idle' | 'starting' | 'live' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [pendingRead, setPendingRead] = useState<string | null>(null);
  const [isScanningFile, setIsScanningFile] = useState<boolean>(false);

  /* ---------- Hard stop: we own the <video>, so no library onabort crashes ---------- */
  const stopCamera = useCallback(() => {
    runIdRef.current += 1;
    if (loopTimerRef.current) {
      clearTimeout(loopTimerRef.current);
      loopTimerRef.current = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
    }
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // ignore
      }
      video.srcObject = null;
    }
  }, []);

  // Secure context + permission probe
  useEffect(() => {
    let mounted = true;
    Promise.resolve().then(async () => {
      if (!mounted || typeof window === 'undefined') return;
      setIsSecure(Boolean(window.isSecureContext));
      if (!navigator.mediaDevices?.getUserMedia) {
        setPermissionState('unsupported');
        return;
      }
      try {
        if (navigator.permissions?.query) {
          const status = await navigator.permissions.query({
            name: 'camera' as PermissionName,
          });
          if (!mounted) return;
          setPermissionState(status.state);
          status.onchange = () => {
            if (mounted) setPermissionState(status.state);
          };
          return;
        }
      } catch {
        // Safari/Firefox may not support 'camera' permission query
      }
      if (mounted) setPermissionState('prompt');
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Stop when step becomes inactive or on unmount
  useEffect(() => {
    if (!active) {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [active, stopCamera]);

  /* ---------- Start camera directly inside the tap gesture ---------- */
  const startCamera = useCallback(
    async (facingOverride?: 'environment' | 'user') => {
      const targetFacing = facingOverride ?? facingMode;
      stopCamera();
      const runId = runIdRef.current;

      setCameraError(null);
      setPendingRead(null);

      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setCameraStatus('error');
        setCameraError(
          'SecurityError: Camera requires HTTPS or localhost (secureContext is false).',
        );
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('error');
        setPermissionState('unsupported');
        setCameraError(
          'NotSupportedError: getUserMedia unavailable. Open in Chrome or Safari (not inside WhatsApp/Telegram).',
        );
        return;
      }

      setCameraStatus('starting');

      let stream: MediaStream;
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: {
              facingMode: { ideal: targetFacing },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
          });
        } catch (firstErr) {
          if (
            firstErr instanceof Error &&
            (firstErr.name === 'NotAllowedError' ||
              firstErr.name === 'SecurityError')
          ) {
            throw firstErr;
          }
          stream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true,
          });
        }
      } catch (err) {
        if (
          err instanceof Error &&
          (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
        ) {
          setPermissionState('denied');
        }
        setCameraStatus('error');
        setCameraError(formatExactError(err));
        return;
      }

      if (runId !== runIdRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      streamRef.current = stream;
      setPermissionState('granted');

      // Continuous autofocus is critical for thin 1D bars on bottles
      const track = stream.getVideoTracks()[0];
      try {
        const caps = (track.getCapabilities?.() ?? {}) as {
          focusMode?: string[];
        };
        if (caps.focusMode?.includes('continuous')) {
          await track.applyConstraints({
            advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
          });
        }
      } catch {
        // Not all devices support focus constraints
      }

      const video = videoRef.current;
      if (!video) {
        stopCamera();
        return;
      }
      video.srcObject = stream;
      video.setAttribute('playsinline', 'true');
      video.muted = true;
      try {
        await video.play();
      } catch (err) {
        if (runId !== runIdRef.current) return;
        stopCamera();
        setCameraStatus('error');
        setCameraError(formatExactError(err));
        return;
      }

      if (runId !== runIdRef.current) return;

      // Pick decode engines: native detector first, ZXing fallback
      const native = await createNativeDetector(mode);
      let zxing: ZxingDecodeFn | null = null;
      try {
        zxing = await createZxingDecoder(mode);
      } catch {
        zxing = null;
      }
      if (runId !== runIdRef.current) return;

      setEngine(
        [native ? 'Native' : null, zxing ? 'ZXing' : null]
          .filter(Boolean)
          .join(' + ') || 'none',
      );
      setCameraStatus('live');

      let lastCandidate: { code: string; at: number } | null = null;
      let tickCount = 0;

      const tick = async () => {
        if (runId !== runIdRef.current) return;
        const v = videoRef.current;
        const canvas = canvasRef.current;
        let decoded: string | null = null;

        if (v && canvas && v.readyState >= 2 && v.videoWidth > 0) {
          const useNative = Boolean(native) && (tickCount % 2 === 0 || !zxing);
          const rotateForVerticalBarcode =
            mode === 'barcode' && tickCount % 4 === 3;
          try {
            // Alternate native BarcodeDetector and ZXing (plus 90°-rotated frames for vertical bottle labels)
            if (useNative && native) {
              const results = await native.detect(v);
              decoded = results.find((r) => r.rawValue)?.rawValue ?? null;
            }
            if (!decoded && zxing) {
              drawToCanvas(
                v,
                canvas,
                v.videoWidth,
                v.videoHeight,
                rotateForVerticalBarcode,
              );
              decoded = zxing(canvas);
            }
          } catch {
            decoded = null;
          }
          tickCount += 1;
        }

        if (runId !== runIdRef.current) return;

        if (decoded) {
          const text = decoded.trim();
          if (mode === 'qr') {
            stopCamera();
            setCameraStatus('idle');
            onDecodeRef.current(text);
            return;
          }

          if (isValidGs1Barcode(text)) {
            const now = Date.now();
            if (
              lastCandidate &&
              lastCandidate.code === text &&
              now - lastCandidate.at <= BARCODE_CONFIRM_WINDOW_MS
            ) {
              stopCamera();
              setCameraStatus('idle');
              setPendingRead(null);
              onDecodeRef.current(text);
              return;
            }
            lastCandidate = { code: text, at: now };
            setPendingRead(text);
          }
        }

        loopTimerRef.current = setTimeout(() => {
          void tick();
        }, SCAN_INTERVAL_MS);
      };

      void tick();
    },
    [facingMode, mode, stopCamera],
  );

  const handleFlip = useCallback(() => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraStatus === 'live' || cameraStatus === 'starting') {
      void startCamera(next);
    }
  }, [cameraStatus, facingMode, startCamera]);

  const handleStop = useCallback(() => {
    stopCamera();
    setCameraStatus('idle');
    setPendingRead(null);
  }, [stopCamera]);

  /* ---------- Still-photo decode (native → ZXing → ZXing rotated 90°) ---------- */
  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsScanningFile(true);
    setCameraError(null);
    const url = URL.createObjectURL(file);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error('Could not load image file.'));
        i.src = url;
      });

      const canvas = document.createElement('canvas');
      let decoded: string | null = null;

      const native = await createNativeDetector(mode);
      if (native) {
        drawToCanvas(img, canvas, img.naturalWidth, img.naturalHeight);
        const results = await native.detect(canvas).catch(() => []);
        decoded = results.find((r) => r.rawValue)?.rawValue ?? null;
      }

      if (!decoded) {
        const zxing = await createZxingDecoder(mode);
        drawToCanvas(img, canvas, img.naturalWidth, img.naturalHeight);
        decoded = zxing(canvas);
        if (!decoded) {
          drawToCanvas(img, canvas, img.naturalWidth, img.naturalHeight, true);
          decoded = zxing(canvas);
        }
      }

      if (!decoded) {
        throw new Error(
          mode === 'barcode'
            ? 'No EAN-13/UPC-A barcode found. Fill the frame with the barcode, keep it sharp and avoid glare.'
            : 'No QR code found. Make sure the whole QR square is visible and sharp.',
        );
      }

      const text = decoded.trim();
      if (mode === 'barcode' && !isValidGs1Barcode(text)) {
        throw new Error(`Read "${text}" but its check digit is invalid. Retake the photo.`);
      }
      onDecodeRef.current(text);
    } catch (err) {
      setCameraError(formatExactError(err));
    } finally {
      URL.revokeObjectURL(url);
      setIsScanningFile(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <canvas ref={canvasRef} className="hidden" />

      <div className="relative overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
        <video
          ref={videoRef}
          muted
          playsInline
          autoPlay
          className={`block h-[240px] w-full object-cover ${
            cameraStatus === 'live' ? '' : 'invisible'
          }`}
        />

        {cameraStatus === 'idle' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-5 text-center">
            <button
              type="button"
              onClick={() => void startCamera()}
              disabled={!active}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />
              Tap to Start Camera
            </button>
            <p className="max-w-[260px] text-[11px] leading-relaxed text-zinc-400">
              {mode === 'barcode'
                ? 'Hold the bottle 10–15 cm away with the barcode flat and horizontal. Avoid glare.'
                : 'Point at the QR on the kiosk screen. Full frame is scanned.'}
            </p>
          </div>
        )}

        {cameraStatus === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-zinc-300">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            <span>Opening camera...</span>
          </div>
        )}

        {cameraStatus === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 px-5 text-center">
            <p className="text-xs font-semibold text-zinc-100">Camera could not start</p>
            <p className="max-w-xs break-words font-mono text-[11px] leading-relaxed text-rose-400">
              {cameraError}
            </p>
            <button
              type="button"
              onClick={() => void startCamera()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-zinc-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Camera
            </button>
          </div>
        )}

        {cameraStatus === 'live' && (
          <>
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                className={`rounded-lg border-2 border-emerald-400/70 ${
                  mode === 'barcode' ? 'h-24 w-[78%]' : 'h-44 w-44'
                }`}
              />
            </div>
            <div className="pointer-events-none absolute left-2.5 top-2.5 rounded-md border border-zinc-800 bg-zinc-950/85 px-2 py-1 font-mono text-[10px] text-emerald-300">
              {mode === 'barcode'
                ? pendingRead
                  ? `Read ${pendingRead} — hold steady`
                  : 'Looking for barcode...'
                : 'Looking for QR...'}
            </div>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-950 px-2.5 py-1.5 font-mono text-[10px] text-zinc-400">
        <span>
          https:{' '}
          <strong className={isSecure ? 'text-emerald-400' : 'text-rose-400'}>
            {isSecure === null ? '...' : isSecure ? 'yes' : 'no'}
          </strong>
        </span>
        <span>
          camera:{' '}
          <strong
            className={
              permissionState === 'granted'
                ? 'text-emerald-400'
                : permissionState === 'denied'
                  ? 'text-rose-400'
                  : 'text-zinc-200'
            }
          >
            {permissionState}
          </strong>
        </span>
        <span>decoder: {engine}</span>
      </div>

      {cameraError && cameraStatus !== 'error' && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 font-mono text-[11px] text-rose-300">
          {cameraError}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-900">
          {isScanningFile ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
          ) : (
            <ImageUp className="h-3.5 w-3.5 text-emerald-400" />
          )}
          <span>
            {isScanningFile
              ? 'Decoding...'
              : mode === 'barcode'
                ? 'Scan Photo of Barcode'
                : 'Scan Photo of QR'}
          </span>
          <input
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleScanImageFile}
            className="sr-only"
          />
        </label>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleFlip}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-white"
          >
            <SwitchCamera className="h-3.5 w-3.5" />
            {facingMode === 'environment' ? 'Use Front' : 'Use Rear'}
          </button>
          {cameraStatus === 'live' && (
            <button
              type="button"
              onClick={handleStop}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-400 hover:text-white"
            >
              <Square className="h-3 w-3" />
              Stop
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
