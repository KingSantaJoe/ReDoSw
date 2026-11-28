'use client';

import { useCallback, useSyncExternalStore } from 'react';

export const DEMO_USER_ID = 'demo-student';
export const DEMO_GPS_STORAGE_KEY = 'redosw_demo_bypass_gps';
const DEMO_GPS_EVENT = 'redosw-demo-gps-change';

export function clientHaversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const earthRadiusMeters = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;

  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return earthRadiusMeters * c;
}

export function formatDistanceMeters(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)}m`;
  }
  return `${(meters / 1000).toFixed(1)}km`;
}

export function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString('en-NG', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function subscribeDemoGps(callback: () => void): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === DEMO_GPS_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener('storage', onStorage);
  window.addEventListener(DEMO_GPS_EVENT, callback);
  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(DEMO_GPS_EVENT, callback);
  };
}

function getDemoGpsSnapshot(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  return window.localStorage.getItem(DEMO_GPS_STORAGE_KEY) === 'true';
}

function getDemoGpsServerSnapshot(): boolean {
  return false;
}

export function useDemoBypassGps(): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(
    subscribeDemoGps,
    getDemoGpsSnapshot,
    getDemoGpsServerSnapshot,
  );

  const setEnabled = useCallback((nextValue: boolean) => {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(
      DEMO_GPS_STORAGE_KEY,
      nextValue ? 'true' : 'false',
    );
    window.dispatchEvent(new Event(DEMO_GPS_EVENT));
  }, []);

  return [enabled, setEnabled];
}

export async function compressImageToJpeg(
  file: File,
  maxWidth = 1024,
  quality = 0.8,
): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: 'image/jpeg';
  sizeKb: number;
}> {
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () =>
        reject(new Error('Could not decode selected image file.'));
      image.src = objectUrl;
    });

    const scale = img.width > maxWidth ? maxWidth / img.width : 1;
    const targetWidth = Math.max(1, Math.round(img.width * scale));
    const targetHeight = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.');
    }

    ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');
    const sizeKb = Math.max(1, Math.round((base64.length * 3) / 4 / 1024));

    return {
      dataUrl,
      base64,
      mimeType: 'image/jpeg',
      sizeKb,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
