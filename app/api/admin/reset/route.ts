import { NextRequest, NextResponse } from 'next/server';
import { resetDemoState } from '@/lib/store';

export async function POST(request: NextRequest) {
  let userId: string | undefined;
  let fullReset = false;
  let resetBins = false;

  try {
    const raw = await request.text();
    if (raw.trim()) {
      const parsed = JSON.parse(raw) as {
        userId?: unknown;
        fullReset?: unknown;
        resetBins?: unknown;
      };
      if (typeof parsed.userId === 'string' && parsed.userId.trim()) {
        userId = parsed.userId.trim();
      }
      if (typeof parsed.fullReset === 'boolean') {
        fullReset = parsed.fullReset;
      }
      if (typeof parsed.resetBins === 'boolean') {
        resetBins = parsed.resetBins;
      }
    }
  } catch {
    return NextResponse.json(
      { success: false, message: 'Invalid JSON request body.' },
      { status: 400 },
    );
  }

  const wallet = resetDemoState({ userId, fullReset, resetBins });
  return NextResponse.json(
    {
      success: true,
      message: fullReset
        ? `Full demo reset complete for ${wallet.userId} (80 starting points restored).`
        : `Cleared cooldown and used QR tokens for ${wallet.userId}.`,
      wallet,
    },
    {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}
