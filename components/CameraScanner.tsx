'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  ImageUp,
  Loader2,
  SwitchCamera,
} from 'lucide-react';

interface CameraScannerProps {
  mode: 'barcode' | 'qr';
  active: boolean;
  onDecode: (decodedText: string) => void;
}

interface CameraOption {
  id: string;
  label: string;
}

const BARCODE_STABILITY_WINDOW_MS = 1500;

function stopMediaTracksInElement(containerId: string) {
  if (typeof document === 'undefined') return;
  const container = document.getElementById(containerId);
  if (!container) return;
  const videos = container.querySelectorAll('video');
  videos.forEach((video) => {
    const stream = video.srcObject as MediaStream | null;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    }
  });
}

export function CameraScanner({ mode, active, onDecode }: CameraScannerProps) {
  const rawId = useId();
  const elementId = `redosw-scanner-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const fileScanElementId = `${elementId}-file`;

  const onDecodeRef = useRef(onDecode);
  useEffect(() => {
    onDecodeRef.current = onDecode;
  }, [onDecode]);

  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [selectedCameraIndex, setSelectedCameraIndex] = useState<number | null>(
    null,
  );
  const [cameraStatus, setCameraStatus] = useState<
    'starting' | 'live' | 'error' | 'paused'
  >(active ? 'starting' : 'paused');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [confirmingCode, setConfirmingCode] = useState<string | null>(null);
  const [isScanningFile, setIsScanningFile] = useState<boolean>(false);

  useEffect(() => {
    if (!active) {
      stopMediaTracksInElement(elementId);
      return;
    }

    let cancelled = false;
    let decodedOnce = false;
    let lastBarcodeRead: { code: string; timestamp: number } | null = null;
    let scannerInstance: {
      isScanning: boolean;
      stop: () => Promise<void>;
      clear: () => void;
    } | null = null;

    const cleanupScanner = async () => {
      const instance = scannerInstance;
      scannerInstance = null;
      if (instance) {
        try {
          if (instance.isScanning) {
            await instance.stop();
          }
        } catch {
          // Ignore stop race conditions
        }
        try {
          instance.clear();
        } catch {
          // Ignore clear race conditions
        }
      }
      stopMediaTracksInElement(elementId);
    };

    const startScanner = async () => {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
          'html5-qrcode'
        );

        if (cancelled) return;

        // Restrict barcode mode strictly to EAN_13 and UPC_A to avoid curved-label partial misreads
        const formatsToSupport =
          mode === 'barcode'
            ? [
                Html5QrcodeSupportedFormats.EAN_13,
                Html5QrcodeSupportedFormats.UPC_A,
              ]
            : [Html5QrcodeSupportedFormats.QR_CODE];

        const detectedCameras = await Html5Qrcode.getCameras().catch(() => []);
        if (cancelled) return;

        if (detectedCameras.length > 0) {
          setCameras(
            detectedCameras.map((c, idx) => ({
              id: c.id,
              label: c.label || `Camera ${idx + 1}`,
            })),
          );
        }

        const scanner = new Html5Qrcode(elementId, {
          formatsToSupport,
          verbose: false,
        });
        scannerInstance = scanner;

        const qrbox =
          mode === 'barcode'
            ? { width: 250, height: 120 }
            : { width: 210, height: 210 };

        const onSuccess = (decodedText: string) => {
          if (cancelled || decodedOnce) return;
          const normalized = decodedText.trim();

          if (mode === 'barcode') {
            const now = Date.now();
            const isConfirmedMatch =
              lastBarcodeRead !== null &&
              lastBarcodeRead.code === normalized &&
              now - lastBarcodeRead.timestamp <= BARCODE_STABILITY_WINDOW_MS;

            if (!isConfirmedMatch) {
              lastBarcodeRead = { code: normalized, timestamp: now };
              setConfirmingCode(normalized);
              return;
            }
          }

          decodedOnce = true;
          setConfirmingCode(null);
          void cleanupScanner().then(() => {
            onDecodeRef.current(normalized);
          });
        };

        const specificCamera =
          selectedCameraIndex !== null && detectedCameras[selectedCameraIndex]
            ? detectedCameras[selectedCameraIndex].id
            : null;

        if (specificCamera) {
          await scanner.start(
            specificCamera,
            { fps: 12, qrbox },
            onSuccess,
            undefined,
          );
        } else {
          try {
            await scanner.start(
              { facingMode: 'environment' },
              { fps: 12, qrbox },
              onSuccess,
              undefined,
            );
          } catch {
            // Fallback for laptop/desktop webcams without an 'environment' camera
            if (detectedCameras.length > 0) {
              await scanner.start(
                detectedCameras[0].id,
                { fps: 12, qrbox },
                onSuccess,
                undefined,
              );
            } else {
              await scanner.start(
                { facingMode: 'user' },
                { fps: 12, qrbox },
                onSuccess,
                undefined,
              );
            }
          }
        }

        if (cancelled) {
          await cleanupScanner();
          return;
        }

        setCameraStatus('live');
        setCameraError(null);
        setConfirmingCode(null);
      } catch (err) {
        if (cancelled) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Camera access denied or unavailable.';
        setCameraStatus('error');
        setCameraError(msg);
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      void cleanupScanner();
    };
  }, [active, elementId, mode, selectedCameraIndex]);

  const handleScanImageFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsScanningFile(true);
    setCameraError(null);

    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
        'html5-qrcode'
      );
      const formatsToSupport =
        mode === 'barcode'
          ? [
              Html5QrcodeSupportedFormats.EAN_13,
              Html5QrcodeSupportedFormats.UPC_A,
            ]
          : [Html5QrcodeSupportedFormats.QR_CODE];

      const fileScanner = new Html5Qrcode(fileScanElementId, {
        formatsToSupport,
        verbose: false,
      });

      try {
        const decoded = await fileScanner.scanFile(file, false);
        onDecodeRef.current(decoded.trim());
      } finally {
        try {
          fileScanner.clear();
        } catch {
          // Ignore cleanup
        }
      }
    } catch {
      setCameraError(
        mode === 'barcode'
          ? 'Could not detect a clear EAN-13 or UPC-A barcode in that photo. Move closer to the barcode lines and try again.'
          : 'Could not detect a QR code in that photo. Make sure the full QR square is sharp and visible.',
      );
    } finally {
      setIsScanningFile(false);
    }
  };

  const handleFlipCamera = () => {
    if (cameras.length < 2) return;
    setCameraStatus('starting');
    setConfirmingCode(null);
    setSelectedCameraIndex((prev) =>
      prev === null ? 1 : (prev + 1) % cameras.length,
    );
  };

  return (
    <div className="space-y-2">
      {/* Hidden container dedicated to still-image scanFile decoding */}
      <div id={fileScanElementId} className="hidden" />

      {!active ? (
        <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/60 px-4 text-center">
          <CameraOff className="h-6 w-6 text-zinc-500" />
          <p className="text-xs text-zinc-400">
            Live camera paused. Resume camera or scan from a photo below.
          </p>
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
          <div
            id={elementId}
            className="min-h-[220px] w-full overflow-hidden [&_video]:w-full [&_video]:object-cover"
          />

          {cameraStatus === 'starting' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/90 text-xs text-zinc-300">
              <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
              <span>Initializing camera...</span>
            </div>
          )}

          {cameraStatus === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/95 px-5 text-center">
              <CameraOff className="h-6 w-6 text-amber-400" />
              <p className="text-xs font-semibold text-zinc-200">
                Live camera stream unavailable
              </p>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                {cameraError ||
                  'Allow camera permission or use "Scan Photo" below.'}
              </p>
            </div>
          )}

          {cameraStatus === 'live' && (
            <div className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-zinc-950/80 px-2.5 py-1 text-[11px] font-medium text-emerald-300 backdrop-blur-md">
              <Camera className="h-3 w-3" />
              <span>
                {mode === 'barcode'
                  ? confirmingCode
                    ? `Confirming ${confirmingCode}... hold steady`
                    : 'Align bottle barcode'
                  : 'Aim at bin kiosk QR'}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Hardware Controls: Flip Camera & Scan from Still Image */}
      <div className="flex items-center justify-between gap-2">
        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white">
          {isScanningFile ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
          ) : (
            <ImageUp className="h-3.5 w-3.5 text-emerald-400" />
          )}
          <span>
            {isScanningFile
              ? 'Decoding...'
              : mode === 'barcode'
                ? 'Scan Barcode Photo'
                : 'Scan QR Photo'}
          </span>
          <input
            type="file"
            accept="image/*"
            onChange={handleScanImageFile}
            className="sr-only"
          />
        </label>

        {active && cameras.length > 1 && (
          <button
            type="button"
            onClick={handleFlipCamera}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:border-zinc-700 hover:text-white"
          >
            <SwitchCamera className="h-3.5 w-3.5 text-blue-400" />
            Switch Lens
          </button>
        )}
      </div>

      {cameraError && cameraStatus !== 'error' && (
        <p className="text-[11px] text-rose-300">{cameraError}</p>
      )}
    </div>
  );
}
