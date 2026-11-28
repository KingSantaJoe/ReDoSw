import { NextRequest, NextResponse } from 'next/server';
import { getWalletSummary, redeemUserReward } from '@/lib/store';
import type { RedeemRewardRequest, RedeemRewardResponse } from '@/lib/types';

export async function GET(request: NextRequest) {
  const userId = request.nextUrl.searchParams.get('userId')?.trim() || 'demo-student';
  const wallet = getWalletSummary(userId);
  return NextResponse.json(wallet, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function POST(request: NextRequest) {
  let body: Partial<RedeemRewardRequest>;
  try {
    body = (await request.json()) as Partial<RedeemRewardRequest>;
  } catch {
    const errRes: RedeemRewardResponse = {
      success: false,
      message: 'Invalid JSON request body.',
    };
    return NextResponse.json(errRes, { status: 400 });
  }

  const rewardId = typeof body.rewardId === 'string' ? body.rewardId.trim() : '';
  const phoneNumber =
    typeof body.phoneNumber === 'string' ? body.phoneNumber.trim() : undefined;
  const userId =
    typeof body.userId === 'string' && body.userId.trim()
      ? body.userId.trim()
      : 'demo-student';

  if (!rewardId) {
    return NextResponse.json(
      { success: false, message: 'Missing required field: rewardId.' },
      { status: 400 },
    );
  }

  const result = redeemUserReward({ userId, rewardId, phoneNumber });
  if (!result.ok) {
    return NextResponse.json(
      { success: false, message: result.error },
      { status: result.statusCode },
    );
  }

  const okRes: RedeemRewardResponse = {
    success: true,
    message: result.receipt.phoneNumber
      ? `Redeemed ${result.receipt.rewardName} for ${result.receipt.phoneNumber}.`
      : `Donation recorded: ${result.receipt.rewardName}. Receipt ${result.receipt.voucherCode}.`,
    receipt: result.receipt,
    wallet: result.wallet,
  };

  return NextResponse.json(okRes, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
