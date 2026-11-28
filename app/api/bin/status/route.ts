import { NextRequest, NextResponse } from 'next/server';
import { getBinEvent, getStoredBinById } from '@/lib/store';

export async function GET(request: NextRequest) {
  const binId = request.nextUrl.searchParams.get('binId')?.trim() ?? '';
  const bin = getStoredBinById(binId);
  if (!bin) {
    return NextResponse.json(
      { error: 'UNKNOWN_BIN' },
      { status: 404, headers: { 'Cache-Control': 'no-store' } },
    );
  }

  return NextResponse.json(
    { binId: bin.id, event: getBinEvent(bin.id) ?? null },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
