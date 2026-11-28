import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  ANTI_FRAUD_RULES,
  getSkuByBarcode,
} from '@/lib/catalog';
import { verifyDropoffImage } from '@/lib/gemma';
import {
  getDropoffSession,
  getStoredBinById,
  getUserSnapshot,
  hasUsedPhotoHash,
  isQrReplayed,
  PhotoHashAlreadyUsedError,
  recordBinEvent,
  recordDropoff,
  recordSessionDropoff,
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

  const sessionId =
    typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
  const session = sessionId ? getDropoffSession(sessionId) : undefined;
  if (sessionId && (!session || session.status !== 'active')) {
    const snapshot = getUserSnapshot(session?.userId ?? 'demo-student');
    return buildFailureResponse(
      409,
      'SESSION_EXPIRED',
      'This drop-off session has expired or ended. Start a new session at the bin.',
      snapshot,
    );
  }

  const userId = session
    ? session.userId
    : typeof payload.userId === 'string' && payload.userId.trim()
      ? payload.userId.trim()
      : 'demo-student';
  const snapshot = getUserSnapshot(userId);

  const barcode = typeof payload.barcode === 'string' ? payload.barcode.trim() : '';
  const sku = barcode ? getSkuByBarcode(barcode) : undefined;
  if (!sku) {
    if (session) {
      recordBinEvent(session.binId, 'rejected', 0);
    }
    return buildFailureResponse(
      400,
      'INVALID_SKU',
      `Unrecognized bottle barcode "${barcode || 'empty'}". Scan a supported PET bottle SKU.`,
      snapshot,
    );
  }

  let binId: string;
  let bin;
  if (session) {
    binId = session.binId;
    bin = getStoredBinById(binId);
    if (!bin) {
      return buildFailureResponse(
        409,
        'SESSION_EXPIRED',
        'The bin for this session is no longer available. Start a new session.',
        snapshot,
      );
    }

    if (snapshot.dailyCountUsed >= snapshot.dailyCap) {
      recordBinEvent(bin.id, 'rejected', 0);
      return buildFailureResponse(
        429,
        'DAILY_CAP_REACHED',
        `Daily limit of ${snapshot.dailyCap} verified bottles reached. Come back tomorrow!`,
        snapshot,
      );
    }
    if (session.bottlesAccepted >= session.maxBottles) {
      recordBinEvent(bin.id, 'rejected', 0);
      return buildFailureResponse(
        429,
        'SESSION_LIMIT_REACHED',
        'This session has reached its bottle limit. Finish the session to see your summary.',
        snapshot,
      );
    }
  } else {
    binId = typeof payload.binId === 'string' ? payload.binId.trim() : '';
    const qrToken =
      typeof payload.qrToken === 'string' ? payload.qrToken.trim() : '';
    bin = binId ? getStoredBinById(binId) : undefined;
    const tokenCheck = bin ? verifyBinToken(bin.id, qrToken) : { valid: false };
    if (!bin || !tokenCheck.valid) {
      return buildFailureResponse(
        400,
        'QR_EXPIRED',
        'Bin QR session token is invalid or expired. Scan the live kiosk display again.',
        snapshot,
      );
    }

    if (isQrReplayed(bin.id, qrToken)) {
      return buildFailureResponse(
        409,
        'QR_REPLAYED',
        'This QR session token has already been used for a drop-off. Wait for the next rotation.',
        snapshot,
      );
    }

    const demoBypassGps =
      payload.demoBypassGps === true && userId === 'demo-student';
    if (!demoBypassGps) {
      const userLat = payload.userLat;
      const userLng = payload.userLng;
      if (
        typeof userLat !== 'number' ||
        !Number.isFinite(userLat) ||
        typeof userLng !== 'number' ||
        !Number.isFinite(userLng)
      ) {
        return buildFailureResponse(
          403,
          'OUT_OF_GEOFENCE',
          `GPS location is required to verify proximity to ${bin.name} (within ${bin.radiusMeters}m).`,
          snapshot,
        );
      }

      const distanceMeters = haversineMeters(
        userLat,
        userLng,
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

    if (snapshot.cooldownSecondsRemaining > 0) {
      return buildFailureResponse(
        429,
        'COOLDOWN_ACTIVE',
        `Anti-fraud cooldown active. Please wait ${snapshot.cooldownSecondsRemaining}s before your next drop-off.`,
        snapshot,
      );
    }
    if (snapshot.dailyCountUsed >= snapshot.dailyCap) {
      return buildFailureResponse(
        429,
        'DAILY_CAP_REACHED',
        `Daily limit of ${snapshot.dailyCap} verified bottles reached. Come back tomorrow!`,
        snapshot,
      );
    }
  }

  const imageBase64 =
    typeof payload.imageBase64 === 'string' ? payload.imageBase64 : '';
  const normalizedImageBase64 = imageBase64
    .replace(/^data:image\/[^;]+;base64,/i, '')
    .replace(/\s+/g, '')
    .trim();
  const photoHash = createHash('sha256')
    .update(normalizedImageBase64)
    .digest('hex');
  if (hasUsedPhotoHash(photoHash, userId)) {
    recordBinEvent(bin.id, 'rejected', 0);
    return buildFailureResponse(
      409,
      'DUPLICATE_PHOTO',
      'This exact drop-off photo has already been submitted. Snap a fresh photo at the bin.',
      snapshot,
    );
  }

  const mimeType =
    typeof payload.mimeType === 'string' ? payload.mimeType : 'image/jpeg';
  const visionResponse = await verifyDropoffImage(
    imageBase64,
    mimeType,
    sku.brand,
  );
  if (!visionResponse.ok) {
    recordBinEvent(bin.id, 'rejected', 0);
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
    recordBinEvent(bin.id, 'rejected', 0);
    return buildFailureResponse(
      422,
      'VISION_REJECTED',
      `Photo rejected by vision audit: ${audit.reason}`,
      snapshot,
      { visionAudit: audit },
    );
  }

  if (session) {
    const recorded = recordSessionDropoff({
      sessionId: session.sessionId,
      sku,
      photoHash,
      visionAudit: audit,
    });
    if (!recorded.ok) {
      recordBinEvent(bin.id, 'rejected', 0);
      const status =
        recorded.errorCode === 'DUPLICATE_PHOTO'
          ? 409
          : recorded.errorCode === 'DAILY_CAP_REACHED'
            ? 429
            : recorded.errorCode === 'SESSION_LIMIT_REACHED'
              ? 429
              : 409;
      const message =
        recorded.errorCode === 'DUPLICATE_PHOTO'
          ? 'This exact drop-off photo has already been submitted. Snap a fresh photo at the bin.'
          : recorded.errorCode === 'DAILY_CAP_REACHED'
            ? `Daily limit of ${recorded.snapshot.dailyCap} verified bottles reached. Come back tomorrow!`
            : recorded.errorCode === 'SESSION_LIMIT_REACHED'
              ? 'This session has reached its bottle limit. Finish the session to see your summary.'
              : 'This drop-off session has expired or ended. Start a new session at the bin.';
      return buildFailureResponse(
        status,
        recorded.errorCode,
        message,
        recorded.snapshot,
      );
    }

    const successBody: VerifyDropoffResponse = {
      approved: true,
      message: `Verified ${sku.brand} drop-off at ${bin.name}! +${sku.points} pts awarded.`,
      pointsAwarded: sku.points,
      newBalance: recorded.snapshot.user.points,
      cooldownSecondsRemaining: recorded.snapshot.cooldownSecondsRemaining,
      dailyCountUsed: recorded.snapshot.dailyCountUsed,
      dailyCap: recorded.snapshot.dailyCap,
      visionAudit: audit,
      sessionProgress: {
        bottlesAccepted: recorded.session.bottlesAccepted,
        bottlesRemaining:
          recorded.session.maxBottles - recorded.session.bottlesAccepted,
        pointsEarned: recorded.session.pointsEarned,
        gramsEarned: recorded.session.gramsEarned,
      },
    };
    return NextResponse.json(successBody, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const qrToken = payload.qrToken?.trim() ?? '';
  let updated;
  try {
    updated = recordDropoff({
      userId: snapshot.user.userId,
      bin,
      sku,
      qrToken,
      photoHash,
      visionAudit: audit,
    });
  } catch (error) {
    if (!(error instanceof PhotoHashAlreadyUsedError)) {
      throw error;
    }
    recordBinEvent(bin.id, 'rejected', 0);
    return buildFailureResponse(
      409,
      'DUPLICATE_PHOTO',
      'This exact drop-off photo has already been submitted. Snap a fresh photo at the bin.',
      getUserSnapshot(snapshot.user.userId),
    );
  }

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
