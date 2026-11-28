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

interface DetectedBarcodeResult {
  rawValue: string;
  format: string;
}

interface BarcodeDetectorInstance {
  detect(source: ImageBitmapSource): Promise<DetectedBarcodeResult[]>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorInstance;
  getSupportedFormats?: () => Promise<string[]>;
}

const DETECT_INTERVAL_MS = 160;
const MAX_LIVE_CANVAS_SIDE = 1024;
const MAX_PHOTO_CANVAS_SIDE = 1400;

let wasmOverridesConfigured = false;

function formatExactError(err: unknown): string {
  if (err instanceof Error) {
    const name = err.name || 'Error';
    const msg = err.message || 'Unknown camera failure';
    return msg.startsWith(name) ? msg : `${name}: ${msg}`;
  }
  if (typeof err === 'string' && err.trim()) {
    return err.trim();
  }
  return 'CameraError: Unknown failure opening video stream';
}

function drawFrameToCanvas(
  source: HTMLVideoElement | HTMLImageElement,
  canvas: HTMLCanvasElement,
  srcWidth: number,
  srcHeight: number,
  maxSide: number,
  rotate90 = false,
): boolean {
  if (srcWidth <= 0 || srcHeight <= 0) return false;
  const scale = Math.min(1, maxSide / Math.max(srcWidth, srcHeight));
  const w = Math.max(1, Math.round(srcWidth * scale));
  const h = Math.max(1, Math.round(srcHeight * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return false;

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
  return true;
}

async function waitForVideoReady(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0) {
    return;
  }
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener('loadedmetadata', check);
      video.removeEventListener('loadeddata', check);
      video.removeEventListener('playing', check);
      resolve();
    };
    const check = () => {
      if (video.readyState >= 2 && video.videoWidth > 0) {
        finish();
      }
    };
    const timer = setTimeout(finish, 4000);
    video.addEventListener('loadedmetadata', check);
    video.addEventListener('loadeddata', check);
    video.addEventListener('playing', check);
  });
}

async function createDetectors(mode: 'barcode' | 'qr'): Promise<{
  native: BarcodeDetectorInstance | null;
  wasm: BarcodeDetectorInstance;
  label: string;
}> {
  const wantedFormats = mode === 'qr' ? ['qr_code'] : ['ean_13', 'upc_a'];

  let native: BarcodeDetectorInstance | null = null;
  if (typeof window !== 'undefined') {
    const NativeDetector = (
      window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }
    ).BarcodeDetector;

    if (NativeDetector) {
      try {
        const supported = NativeDetector.getSupportedFormats
          ? await NativeDetector.getSupportedFormats()
          : wantedFormats;
        if (wantedFormats.every((fmt) => supported.includes(fmt))) {
          native = new NativeDetector({ formats: wantedFormats });
        }
      } catch {
        native = null;
      }
    }
  }

  const ponyfill = await import('barcode-detector/ponyfill');
  if (!wasmOverridesConfigured) {
    ponyfill.setZXingModuleOverrides({
      locateFile: (path: string, prefix: string) =>
        path.endsWith('.wasm') ? '/wasm/zxing_reader.wasm' : prefix + path,
    });
    wasmOverridesConfigured = true;
  }

  const wasm = new ponyfill.BarcodeDetector({
    formats: wantedFormats as ('qr_code' | 'ean_13' | 'upc_a')[],
  });

  return {
    native,
    wasm,
    label: native ? 'Native+WASM' : 'WASM',
  };
}

export function CameraScanner({ mode, active, onDecode }: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const runIdRef = useRef<number>(0);
  const userStoppedRef = useRef<boolean>(false);

  const onDecodeRef = useRef(onDecode);
  useEffect(() => {
    onDecodeRef.current = onDecode;
  }, [onDecode]);

  const [isSecure, setIsSecure] = useState<boolean | null>(null);
  const [permissionState, setPermissionState] = useState<string>('checking');
  const [engine, setEngine] = useState<string>('—');
  const [streamRes, setStreamRes] = useState<string>('');
  const [useFront, setUseFront] = useState<boolean>(false);
  const [cameraStatus, setCameraStatus] = useState<
    'idle' | 'starting' | 'live' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isScanningFile, setIsScanningFile] = useState<boolean>(false);

  const stopCamera = useCallback(() => {
    runIdRef.current += 1;
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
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
        // Ignore pause error
      }
      video.srcObject = null;
    }
  }, []);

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
        // Safari/Firefox may not support querying 'camera' permission
      }
      if (mounted) setPermissionState('prompt');
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!active) {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [active, stopCamera]);

  const startCamera = useCallback(
    async (frontOverride?: boolean) => {
      const targetFront = frontOverride ?? useFront;
      userStoppedRef.current = false;
      stopCamera();
      const runId = runIdRef.current;

      setCameraError(null);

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
            video: {
              facingMode: { ideal: targetFront ? 'user' : 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch (primaryErr) {
          if (
            primaryErr instanceof Error &&
            (primaryErr.name === 'NotAllowedError' ||
              primaryErr.name === 'SecurityError')
          ) {
            throw primaryErr;
          }
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
      } catch (err) {
        if (
          err instanceof Error &&
          (err.name === 'NotAllowedError' ||
            err.name === 'PermissionDeniedError')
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
        // Ignore unsupported focus constraints
      }

      const video = videoRef.current;
      if (!video) {
        stopCamera();
        return;
      }

      // Set inline playback properties explicitly before attaching srcObject (crucial on Android Chrome)
      video.muted = true;
      video.playsInline = true;
      video.setAttribute('playsinline', 'true');
      video.srcObject = stream;

      try {
        await video.play();
        await waitForVideoReady(video);
      } catch (err) {
        if (runId !== runIdRef.current) return;
        stopCamera();
        setCameraStatus('error');
        setCameraError(formatExactError(err));
        return;
      }

      if (runId !== runIdRef.current) return;

      if (video.videoWidth > 0 && video.videoHeight > 0) {
        setStreamRes(`${video.videoWidth}×${video.videoHeight}`);
      }

      let detectors: {
        native: BarcodeDetectorInstance | null;
        wasm: BarcodeDetectorInstance;
        label: string;
      };
      try {
        detectors = await createDetectors(mode);
      } catch (err) {
        if (runId !== runIdRef.current) return;
        stopCamera();
        setCameraStatus('error');
        setCameraError(formatExactError(err));
        return;
      }

      if (runId !== runIdRef.current) return;

      let activeNative = detectors.native;
      setEngine(detectors.label);
      setCameraStatus('live');

      let inFlight = false;
      let tickCount = 0;

      intervalRef.current = setInterval(() => {
        if (inFlight || runId !== runIdRef.current) return;
        const v = videoRef.current;
        const canvas = canvasRef.current;
        if (!v || !canvas || v.readyState < 2 || v.videoWidth === 0) return;

        inFlight = true;
        const rotateForVerticalBarcode =
          mode === 'barcode' && tickCount % 3 === 2;
        tickCount += 1;

        const runDetect = async () => {
          const drew = drawFrameToCanvas(
            v,
            canvas,
            v.videoWidth,
            v.videoHeight,
            MAX_LIVE_CANVAS_SIDE,
            rotateForVerticalBarcode,
          );
          if (!drew) return [];

          // 1. Try native hardware BarcodeDetector on the canvas if active
          if (activeNative && !rotateForVerticalBarcode) {
            try {
              const nativeRes = await activeNative.detect(canvas);
              if (nativeRes && nativeRes.length > 0) {
                return nativeRes;
              }
            } catch {
              // Permanently disable broken native detector on this device and fall back to WASM
              activeNative = null;
              setEngine('WASM');
            }
          }

          // 2. Always fall back to self-hosted ZXing-C++ WASM when native returns empty/throws
          return detectors.wasm.detect(canvas);
        };

        runDetect()
          .then((results) => {
            if (runId !== runIdRef.current || !results || results.length === 0) {
              return;
            }

            for (const item of results) {
              const raw = item.rawValue?.trim();
              if (!raw) continue;

              if (mode === 'barcode' && !isValidGs1Barcode(raw)) {
                continue;
              }

              stopCamera();
              setCameraStatus('idle');
              onDecodeRef.current(raw);
              return;
            }
          })
          .catch(() => {
            // Ignore single-frame failures
          })
          .finally(() => {
            inFlight = false;
          });
      }, DETECT_INTERVAL_MS);
    },
    [mode, stopCamera, useFront],
  );

  // Auto-start when active and permission is already granted (unless user tapped Stop)
  useEffect(() => {
    if (
      !active ||
      userStoppedRef.current ||
      permissionState !== 'granted' ||
      cameraStatus !== 'idle'
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void startCamera();
    }, 0);
    return () => clearTimeout(timer);
  }, [active, cameraStatus, permissionState, startCamera]);

  const handleFlipLens = useCallback(() => {
    const nextFront = !useFront;
    setUseFront(nextFront);
    if (cameraStatus === 'live' || cameraStatus === 'starting') {
      void startCamera(nextFront);
    }
  }, [cameraStatus, startCamera, useFront]);

  const handleStop = useCallback(() => {
    userStoppedRef.current = true;
    stopCamera();
    setCameraStatus('idle');
  }, [stopCamera]);

  const handleScanImageFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsScanningFile(true);
    setCameraError(null);
    const objectUrl = URL.createObjectURL(file);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('Could not load selected photo.'));
        image.src = objectUrl;
      });

      const detectors = await createDetectors(mode);
      setEngine(detectors.label);

      const offscreen = document.createElement('canvas');
      const detectOnCanvas = async (rotate: boolean) => {
        drawFrameToCanvas(
          img,
          offscreen,
          img.naturalWidth,
          img.naturalHeight,
          MAX_PHOTO_CANVAS_SIDE,
          rotate,
        );
        if (detectors.native) {
          const nRes = await detectors.native.detect(offscreen).catch(() => []);
          if (nRes.length > 0) return nRes;
        }
        return detectors.wasm.detect(offscreen);
      };

      let results = await detectOnCanvas(false);
      if (results.length === 0 && mode === 'barcode') {
        results = await detectOnCanvas(true);
      }

      const match = results.find((r) => {
        const val = r.rawValue?.trim();
        if (!val) return false;
        return mode === 'qr' ? true : isValidGs1Barcode(val);
      });

      if (!match) {
        const firstRaw = results.find((r) => r.rawValue)?.rawValue?.trim();
        if (firstRaw && mode === 'barcode') {
          throw new Error(
            `Read "${firstRaw}" but GS1 check digit failed. Keep barcode flat and sharp.`,
          );
        }
        throw new Error(
          mode === 'barcode'
            ? 'No EAN-13/UPC-A barcode found in photo. Fill frame and avoid glare.'
            : 'No QR code found in photo. Ensure the entire QR square is sharp.',
        );
      }

      onDecodeRef.current(match.rawValue.trim());
    } catch (err) {
      setCameraError(formatExactError(err));
    } finally {
      URL.revokeObjectURL(objectUrl);
      setIsScanningFile(false);
    }
  };

  return (
    <div className="space-y-2.5">
      <canvas ref={canvasRef} className="hidden" />

      <div className="relative h-[240px] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
        {/* Never use display:none on Android Chrome <video>; keep surface mounted with opacity toggle */}
        <video
          ref={videoRef}
          playsInline
          muted
          autoPlay
          className={`h-full w-full object-cover transition-opacity ${
            cameraStatus === 'live'
              ? 'opacity-100'
              : 'pointer-events-none opacity-0'
          }`}
        />

        {cameraStatus === 'idle' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-zinc-950 px-5 text-center">
            <button
              type="button"
              onClick={() => void startCamera()}
              disabled={!active}
              className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-50"
            >
              <Camera className="h-4 w-4" />
              Start / Allow Camera
            </button>
            <p className="max-w-[260px] text-[11px] leading-relaxed text-zinc-400">
              {mode === 'barcode'
                ? 'Hold bottle 10–15 cm away with barcode clear and glare-free.'
                : 'Point at the rotating QR on the bin kiosk screen.'}
            </p>
          </div>
        )}

        {cameraStatus === 'starting' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/95 text-xs text-zinc-300">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
            <span>Starting camera...</span>
          </div>
        )}

        {cameraStatus === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-zinc-950/95 px-5 text-center">
            <p className="text-xs font-semibold text-zinc-100">
              Camera blocked or unavailable
            </p>
            <p className="max-w-xs break-words font-mono text-[11px] leading-relaxed text-rose-400">
              {cameraError}
            </p>
            <button
              type="button"
              onClick={() => void startCamera()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Start / Allow Camera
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
                ? 'Scanning full frame (EAN-13 / UPC-A)'
                : 'Scanning full frame (QR)'}
            </div>
          </>
        )}
      </div>

      {/* Diagnostics Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/90 bg-zinc-950 px-2.5 py-1.5 font-mono text-[10px] text-zinc-400">
        <span>
          https:{' '}
          <strong className={isSecure ? 'text-emerald-400' : 'text-rose-400'}>
            {isSecure === null ? '...' : isSecure ? 'yes' : 'no'}
          </strong>
        </span>
        <span>
          perm:{' '}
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
        <span>
          engine: <strong className="text-zinc-200">{engine}</strong>
          {cameraStatus === 'live' && streamRes ? ` (${streamRes})` : ''}
        </span>
      </div>

      {cameraError && cameraStatus !== 'error' && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 font-mono text-[11px] text-rose-300">
          {cameraError}
        </div>
      )}

      {/* Always-available Still-Photo Scan & Lens Controls */}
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
            onClick={handleFlipLens}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-white"
          >
            <SwitchCamera className="h-3.5 w-3.5" />
            {useFront ? 'Use Rear' : 'Use Front'}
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
