'use client';

import { useRef, useState } from 'react';
import { Scanner } from '@yudiel/react-qr-scanner';
import type { BarcodeFormat } from 'barcode-detector';
import { ImageUp, Loader2, RefreshCw, SwitchCamera } from 'lucide-react';
import { isValidGs1Barcode } from '@/lib/catalog';

interface CameraScannerProps {
  mode: 'barcode' | 'qr';
  active: boolean;
  onDecode: (decodedText: string) => void;
}

interface BarcodeDetectorInstance {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue: string }>>;
}

interface NativeBarcodeDetectorConstructor {
  new (options?: { formats?: BarcodeFormat[] }): BarcodeDetectorInstance;
  getSupportedFormats?: () => Promise<readonly BarcodeFormat[]>;
}

let wasmOverridesConfigured = false;

export function CameraScanner({ mode, active, onDecode }: CameraScannerProps) {
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [isScanningPhoto, setIsScanningPhoto] = useState(false);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const [useFront, setUseFront] = useState(false);
  const hasDecodedRef = useRef(false);
  const paused = !active || cameraError !== null;

  const handleScan = (detectedCodes: Array<{ rawValue?: string }>) => {
    if (hasDecodedRef.current) return;

    const rawValue = detectedCodes[0]?.rawValue?.trim();
    if (!rawValue) return;

    if (mode === 'barcode' && !isValidGs1Barcode(rawValue)) return;

    hasDecodedRef.current = true;
    onDecode(rawValue);
  };

  const handleScanPhoto = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setPhotoError(null);
    setIsScanningPhoto(true);

    let bitmap: ImageBitmap | null = null;
    try {
      bitmap = await createImageBitmap(file);
      const formats: BarcodeFormat[] =
        mode === 'qr' ? ['qr_code'] : ['ean_13', 'upc_a'];
      const nativeConstructor = (
        window as Window & {
          BarcodeDetector?: NativeBarcodeDetectorConstructor;
        }
      ).BarcodeDetector;

      let detector: BarcodeDetectorInstance | null = null;
      if (nativeConstructor) {
        try {
          const supported = nativeConstructor.getSupportedFormats
            ? await nativeConstructor.getSupportedFormats()
            : formats;
          if (formats.every((format) => supported.includes(format))) {
            detector = new nativeConstructor({ formats });
          }
        } catch {
          detector = null;
        }
      }

      if (!detector) {
        const ponyfill = await import('barcode-detector/ponyfill');
        if (!wasmOverridesConfigured) {
          ponyfill.setZXingModuleOverrides({
            locateFile: (path: string, prefix: string) =>
              path.endsWith('.wasm') ? '/wasm/zxing_reader.wasm' : prefix + path,
          });
          wasmOverridesConfigured = true;
        }
        detector = new ponyfill.BarcodeDetector({ formats });
      }

      const detectedCodes = await detector.detect(bitmap);
      const rawValue = detectedCodes[0]?.rawValue?.trim();
      if (
        !rawValue ||
        (mode === 'barcode' && !isValidGs1Barcode(rawValue))
      ) {
        setPhotoError(
          mode === 'barcode'
            ? 'No valid GS1 barcode was found in that photo.'
            : 'No QR code was found in that photo.',
        );
        return;
      }

      hasDecodedRef.current = true;
      onDecode(rawValue);
    } catch (error) {
      setPhotoError(
        error instanceof Error
          ? `Could not decode this photo: ${error.message}`
          : 'Could not decode this photo. Try a clearer image.',
      );
    } finally {
      bitmap?.close();
      setIsScanningPhoto(false);
    }
  };

  const handleCameraError = (error: { message?: string }) => {
    const details = error.message?.trim();
    setCameraError(
      `${details ? `${details} ` : ''}Check camera permissions, then open ReDoSw directly in Chrome or Safari over HTTPS (not inside an in-app browser).`,
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="relative h-[240px] overflow-hidden rounded-xl border border-zinc-800 bg-zinc-950">
        <Scanner
          key={cameraAttempt}
          formats={mode === 'qr' ? ['qr_code'] : ['ean_13', 'upc_a']}
          constraints={{ facingMode: useFront ? 'user' : 'environment' }}
          components={{ torch: true, zoom: true, finder: true }}
          scanDelay={250}
          paused={paused}
          styles={{
            container: { width: '100%', height: '100%' },
            video: { width: '100%', height: '100%', objectFit: 'cover' },
          }}
          onScan={handleScan}
          onError={handleCameraError}
        />

        {cameraError && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-zinc-950/95 px-5 text-center">
            <p className="text-xs font-semibold text-zinc-100">
              Camera unavailable
            </p>
            <p className="max-w-xs text-[11px] leading-relaxed text-rose-300">
              {cameraError}
            </p>
            <button
              type="button"
              onClick={() => {
                hasDecodedRef.current = false;
                setCameraError(null);
                setCameraAttempt((attempt) => attempt + 1);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Retry Camera
            </button>
          </div>
        )}
      </div>

      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-zinc-700 hover:bg-zinc-900">
        {isScanningPhoto ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
        ) : (
          <ImageUp className="h-3.5 w-3.5 text-emerald-400" />
        )}
        <span>{isScanningPhoto ? 'Decoding...' : 'Scan Photo'}</span>
        <input
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleScanPhoto}
          disabled={isScanningPhoto}
          className="sr-only"
        />
      </label>

      <button
        type="button"
        onClick={() => {
          setUseFront((front) => !front);
          setCameraAttempt((attempt) => attempt + 1);
        }}
        className="ml-2 inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:border-zinc-700 hover:text-white"
      >
        <SwitchCamera className="h-3.5 w-3.5" />
        {useFront ? 'Use Rear' : 'Use Front'}
      </button>

      {photoError && (
        <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-300">
          {photoError}
        </p>
      )}
    </div>
  );
}
