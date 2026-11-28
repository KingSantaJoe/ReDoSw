import crypto from 'node:crypto';
import { ANTI_FRAUD_RULES } from './catalog';
import type { BinTokenPayload } from './types';

function getSecret(): string {
  return process.env.BIN_QR_SECRET || 'redosw-fuoye-build54-secret-2026';
}

export function generateBinToken(
  binId: string,
  windowOffset = 0,
): BinTokenPayload {
  const windowDurationSeconds = ANTI_FRAUD_RULES.QR_WINDOW_SECONDS;
  const windowMs = windowDurationSeconds * 1000;
  const nowMs = Date.now();
  const window = Math.floor(nowMs / windowMs) + windowOffset;

  const token = crypto
    .createHmac('sha256', getSecret())
    .update(`${binId}:${window}`)
    .digest('hex')
    .slice(0, 12);

  const elapsedInWindowMs = nowMs % windowMs;
  const expiresInSeconds = Math.max(
    1,
    Math.ceil((windowMs - elapsedInWindowMs) / 1000),
  );

  return {
    binId,
    token,
    window,
    expiresInSeconds,
    windowDurationSeconds,
  };
}

export function verifyBinToken(
  binId: string,
  token: string,
): { valid: boolean; window?: number } {
  const normalized = typeof token === 'string' ? token.trim().toLowerCase() : '';
  if (!/^[0-9a-f]{12}$/.test(normalized)) {
    return { valid: false };
  }

  const providedBuf = Buffer.from(normalized, 'utf8');

  for (const offset of [0, -1]) {
    const candidate = generateBinToken(binId, offset);
    const expectedBuf = Buffer.from(candidate.token, 'utf8');
    if (
      providedBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(providedBuf, expectedBuf)
    ) {
      return { valid: true, window: candidate.window };
    }
  }

  return { valid: false };
}

export function haversineMeters(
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
