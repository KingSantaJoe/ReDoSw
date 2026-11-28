import { NextRequest, NextResponse } from 'next/server';
import { getStoredBinById, startDropoffSession } from '@/lib/store';
import { haversineMeters, verifyBinToken } from '@/lib/totp';

function failure(status: number, errorCode: string, message: string) {
  return NextResponse.json(
    { success: false, errorCode, message },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(request: NextRequest) {
  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return failure(400, 'INVALID_REQUEST', 'Invalid JSON request body.');
  }

  const userId =
    typeof payload.userId === 'string' && payload.userId.trim()
      ? payload.userId.trim()
      : 'demo-student';
  const binId = typeof payload.binId === 'string' ? payload.binId.trim() : '';
  const qrToken =
    typeof payload.qrToken === 'string' ? payload.qrToken.trim() : '';
  const bin = binId ? getStoredBinById(binId) : undefined;
  if (!bin || !verifyBinToken(bin.id, qrToken).valid) {
    return failure(
      400,
      'QR_EXPIRED',
      'Bin QR session token is invalid or expired. Scan the live kiosk display again.',
    );
  }

  const demoBypassGps =
    payload.demoBypassGps === true && userId === 'demo-student';
  if (!demoBypassGps) {
    const userLat =
      typeof payload.userLat === 'number' && Number.isFinite(payload.userLat)
        ? payload.userLat
        : undefined;
    const userLng =
      typeof payload.userLng === 'number' && Number.isFinite(payload.userLng)
        ? payload.userLng
        : undefined;
    if (userLat === undefined || userLng === undefined) {
      return failure(
        403,
        'OUT_OF_GEOFENCE',
        `GPS location is required to verify proximity to ${bin.name} (within ${bin.radiusMeters}m).`,
      );
    }

    const distanceMeters = haversineMeters(
      userLat,
      userLng,
      bin.lat,
      bin.lng,
    );
    if (distanceMeters > bin.radiusMeters) {
      return failure(
        403,
        'OUT_OF_GEOFENCE',
        `You are ${Math.round(distanceMeters)}m away from ${bin.name}. Move within ${bin.radiusMeters}m to start a session.`,
      );
    }
  }

  const result = startDropoffSession({ userId, binId: bin.id, qrToken });
  if (!result.ok) {
    const messages = {
      QR_REPLAYED:
        'This QR session token has already been used. Wait for the next rotation.',
      COOLDOWN_ACTIVE: `Anti-fraud cooldown active. Please wait ${result.snapshot.cooldownSecondsRemaining}s before starting another session.`,
      DAILY_CAP_REACHED: `Daily limit of ${result.snapshot.dailyCap} verified bottles reached. Come back tomorrow!`,
      SESSION_ACTIVE: 'You already have an active bottle session. Continue it or finish it first.',
    };
    const status =
      result.errorCode === 'COOLDOWN_ACTIVE' ||
      result.errorCode === 'DAILY_CAP_REACHED'
        ? 429
        : 409;
    return NextResponse.json(
      {
        success: false,
        errorCode: result.errorCode,
        message: messages[result.errorCode],
        cooldownSecondsRemaining: result.snapshot.cooldownSecondsRemaining,
        dailyCountUsed: result.snapshot.dailyCountUsed,
        dailyCap: result.snapshot.dailyCap,
      },
      { status, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return NextResponse.json(
    {
      success: true,
      sessionId: result.session.sessionId,
      binId: result.session.binId,
      createdAt: result.session.createdAt,
      expiresAt: result.session.expiresAt,
      hardExpiresAt: result.session.hardExpiresAt,
      bottlesAccepted: result.session.bottlesAccepted,
      maxBottles: result.session.maxBottles,
      pointsEarned: result.session.pointsEarned,
      gramsEarned: result.session.gramsEarned,
      cooldownSecondsRemaining: result.snapshot.cooldownSecondsRemaining,
      dailyCountUsed: result.snapshot.dailyCountUsed,
      dailyCap: result.snapshot.dailyCap,
    },
    { status: 201, headers: { 'Cache-Control': 'no-store' } },
  );
}
