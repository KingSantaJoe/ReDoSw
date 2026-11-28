import { NextRequest, NextResponse } from 'next/server';
import {
  ANTI_FRAUD_RULES,
  getSkuByBarcode,
} from '@/lib/catalog';
import { verifyDropoffImage } from '@/lib/gemma';
import {
  getStoredBinById,
  getUserSnapshot,
  isQrReplayed,
  recordDropoff,
} from '@/lib/store';
import { haversineMeters, verifyBinToken } from '@/lib/totp';
import type {
  DropoffErrorCode,
  VerifyDropoffRequest,
  VerifyDropoffResponse,
} from '@/lib/types';

function buildFailureResponse(
  status: number,
  errorCode: DropoffErrorCode,
  message: string,
  snapshot: ReturnType<typeof getUserSnapshot>,
  extra?: Partial<VerifyDropoffResponse>,
) {
  const body: VerifyDropoffResponse = {
    approved: false,
    errorCode,
    message,
    pointsAwarded: 0,
    newBalance: snapshot.user.points,
    cooldownSecondsRemaining: snapshot.cooldownSecondsRemaining,
    dailyCountUsed: snapshot.dailyCountUsed,
    dailyCap: snapshot.dailyCap,
    ...extra,
  };
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function POST(request: NextRequest) {
  let payload: Partial<VerifyDropoffRequest>;
  try {
    payload = (await request.json()) as Partial<VerifyDropoffRequest>;
  } catch {
    const fallbackSnapshot = getUserSnapshot('demo-student');
    return buildFailureResponse(
      400,
      'INVALID_SKU',
      'Invalid JSON request body.',
      fallbackSnapshot,
    );
  }

  const userId =
    typeof payload.userId === 'string' && payload.userId.trim()
      ? payload.userId.trim()
      : 'demo-student';
  const snapshot = getUserSnapshot(userId);

  // Step 1: Validate barcode in BOTTLE_SKUS
  const barcode = typeof payload.barcode === 'string' ? payload.barcode.trim() : '';
  const sku = barcode ? getSkuByBarcode(barcode) : undefined;
  if (!sku) {
    return buildFailureResponse(
      400,
      'INVALID_SKU',
      `Unrecognized bottle barcode "${barcode || 'empty'}". Scan a supported PET bottle SKU.`,
      snapshot,
    );
  }

  // Step 2: Validate binId exists and verifyBinToken(binId, qrToken)
  const binId = typeof payload.binId === 'string' ? payload.binId.trim() : '';
  const qrToken = typeof payload.qrToken === 'string' ? payload.qrToken.trim() : '';
  const bin = binId ? getStoredBinById(binId) : undefined;
  const tokenCheck = bin ? verifyBinToken(bin.id, qrToken) : { valid: false };
  if (!bin || !tokenCheck.valid) {
    return buildFailureResponse(
      400,
      'QR_EXPIRED',
      'Bin QR session token is invalid or expired. Scan the live kiosk display again.',
      snapshot,
    );
  }

  // Step 3: Prevent QR token replay
  if (isQrReplayed(bin.id, qrToken)) {
    return buildFailureResponse(
      409,
      'QR_REPLAYED',
      'This QR session token has already been used for a drop-off. Wait for the next rotation.',
      snapshot,
    );
  }

  // Step 4: Geofence check unless demoBypassGps is enabled
  if (!payload.demoBypassGps) {
    const hasCoords =
      typeof payload.userLat === 'number' &&
      Number.isFinite(payload.userLat) &&
      typeof payload.userLng === 'number' &&
      Number.isFinite(payload.userLng);

    if (!hasCoords) {
      return buildFailureResponse(
        403,
        'OUT_OF_GEOFENCE',
        `GPS location is required to verify proximity to ${bin.name} (within ${bin.radiusMeters}m).`,
        snapshot,
      );
    }

    const distanceMeters = haversineMeters(
      payload.userLat as number,
      payload.userLng as number,
      bin.lat,
      bin.lng,
    );
    if (distanceMeters > bin.radiusMeters) {
      return buildFailureResponse(
        403,
        'OUT_OF_GEOFENCE',
        `You are ${Math.round(distanceMeters)}m away from ${bin.name}. Move within ${bin.radiusMeters}m to drop off.`,
        snapshot,
      );
    }
  }

  // Step 5: Check user cooldown (< 120s since lastDropoffAt)
  if (snapshot.cooldownSecondsRemaining > 0) {
    return buildFailureResponse(
      429,
      'COOLDOWN_ACTIVE',
      `Anti-fraud cooldown active. Please wait ${snapshot.cooldownSecondsRemaining}s before your next drop-off.`,
      snapshot,
    );
  }

  // Step 6: Check user daily cap (>= 10 drop-offs today)
  if (snapshot.dailyCountUsed >= snapshot.dailyCap) {
    return buildFailureResponse(
      429,
      'DAILY_CAP_REACHED',
      `Daily limit of ${snapshot.dailyCap} verified bottles reached. Come back tomorrow!`,
      snapshot,
    );
  }

  // Step 7: Gemma Vision audit (only runs after all deterministic checks pass)
  const imageBase64 =
    typeof payload.imageBase64 === 'string' ? payload.imageBase64 : '';
  const mimeType =
    typeof payload.mimeType === 'string' ? payload.mimeType : 'image/jpeg';

  const visionResponse = await verifyDropoffImage(
    imageBase64,
    mimeType,
    sku.brand,
  );
  if (!visionResponse.ok) {
    return buildFailureResponse(
      502,
      'VISION_ERROR',
      visionResponse.error,
      snapshot,
    );
  }

  const audit = visionResponse.result;
  const meetsVisionCriteria =
    audit.is_pet_bottle &&
    audit.is_empty_or_crushed &&
    audit.in_bin_context &&
    audit.confidence >= ANTI_FRAUD_RULES.MIN_VISION_CONFIDENCE;

  if (!meetsVisionCriteria) {
    return buildFailureResponse(
      422,
      'VISION_REJECTED',
      `Photo rejected by vision audit: ${audit.reason}`,
      snapshot,
      { visionAudit: audit },
    );
  }

  // Step 8: Approve and persist drop-off
  const updated = recordDropoff({
    userId: snapshot.user.userId,
    bin,
    sku,
    qrToken,
    visionAudit: audit,
  });

  const successBody: VerifyDropoffResponse = {
    approved: true,
    message: `Verified ${sku.brand} drop-off at ${bin.name}! +${sku.points} pts awarded.`,
    pointsAwarded: sku.points,
    newBalance: updated.user.points,
    cooldownSecondsRemaining: updated.cooldownSecondsRemaining,
    dailyCountUsed: updated.dailyCountUsed,
    dailyCap: updated.dailyCap,
    visionAudit: audit,
  };

  return NextResponse.json(successBody, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
