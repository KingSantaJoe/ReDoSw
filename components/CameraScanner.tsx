'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Camera, CameraOff, Loader2 } from 'lucide-react';

interface CameraScannerProps {
  mode: 'barcode' | 'qr';
  active: boolean;
  onDecode: (decodedText: string) => void;
}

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

  const onDecodeRef = useRef(onDecode);
  useEffect(() => {
    onDecodeRef.current = onDecode;
  }, [onDecode]);

  const [cameraStatus, setCameraStatus] = useState<
    'starting' | 'live' | 'error' | 'paused'
  >(active ? 'starting' : 'paused');
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    if (!active) {
      stopMediaTracksInElement(elementId);
      return;
    }

    let cancelled = false;
    let decodedOnce = false;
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

        const formatsToSupport =
          mode === 'barcode'
            ? [
                Html5QrcodeSupportedFormats.EAN_13,
                Html5QrcodeSupportedFormats.EAN_8,
                Html5QrcodeSupportedFormats.UPC_A,
                Html5QrcodeSupportedFormats.CODE_128,
              ]
            : [Html5QrcodeSupportedFormats.QR_CODE];

        const scanner = new Html5Qrcode(elementId, {
          formatsToSupport,
          verbose: false,
        });
        scannerInstance = scanner;

        const qrbox =
          mode === 'barcode'
            ? { width: 250, height: 120 }
            : { width: 210, height: 210 };

        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox },
          (decodedText) => {
            if (cancelled || decodedOnce) return;
            decodedOnce = true;
            void cleanupScanner().then(() => {
              onDecodeRef.current(decodedText);
            });
          },
          undefined,
        );

        if (cancelled) {
          await cleanupScanner();
          return;
        }

        setCameraStatus('live');
        setCameraError(null);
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
  }, [active, elementId, mode]);

  if (!active) {
    return (
      <div className="flex h-44 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-zinc-800 bg-zinc-950/60 px-4 text-center">
        <CameraOff className="h-6 w-6 text-zinc-500" />
        <p className="text-xs text-zinc-400">
          Camera paused. Use manual fallback below or resume camera.
        </p>
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950">
      <div
        id={elementId}
        className="min-h-[220px] w-full overflow-hidden [&_video]:w-full [&_video]:object-cover"
      />

      {cameraStatus === 'starting' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/90 text-xs text-zinc-300">
          <Loader2 className="h-5 w-5 animate-spin text-emerald-400" />
          <span>Initializing rear camera...</span>
        </div>
      )}

      {cameraStatus === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950/95 px-5 text-center">
          <CameraOff className="h-6 w-6 text-amber-400" />
          <p className="text-xs font-semibold text-zinc-200">
            Camera unavailable on this device
          </p>
          <p className="text-[11px] leading-relaxed text-zinc-400">
            {cameraError ||
              'Allow camera permissions or use the quick manual fallback below.'}
          </p>
        </div>
      )}

      {cameraStatus === 'live' && (
        <div className="pointer-events-none absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-zinc-950/80 px-2.5 py-1 text-[11px] font-medium text-emerald-300 backdrop-blur-md">
          <Camera className="h-3 w-3" />
          <span>
            {mode === 'barcode'
              ? 'Align bottle barcode'
              : 'Aim at bin kiosk QR'}
          </span>
        </div>
      )}
    </div>
  );
}
