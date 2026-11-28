import { NextRequest, NextResponse } from 'next/server';
import { getStoredBinById } from '@/lib/store';
import { generateBinToken } from '@/lib/totp';

export async function GET(request: NextRequest) {
  const binId = request.nextUrl.searchParams.get('binId')?.trim();

  if (!binId) {
    return NextResponse.json(
      { error: 'Missing required query parameter: binId' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const bin = getStoredBinById(binId);
  if (!bin) {
    return NextResponse.json(
      { error: `Unknown binId: ${binId}` },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  const payload = generateBinToken(bin.id);
  return NextResponse.json(payload, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
