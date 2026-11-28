import { NextRequest, NextResponse } from 'next/server';
import { addBin, deleteBin, getAllBins, isSeedBin } from '@/lib/store';

export async function GET() {
  return NextResponse.json(
    { bins: getAllBins() },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 },
    );
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const landmark = typeof body.landmark === 'string' ? body.landmark.trim() : '';
  const lat = typeof body.lat === 'number' ? body.lat : Number(body.lat);
  const lng = typeof body.lng === 'number' ? body.lng : Number(body.lng);
  const rawRadius =
    body.radiusMeters === undefined ? 60 : Number(body.radiusMeters);

  if (!name) {
    return NextResponse.json(
      { error: 'Bin name is required.' },
      { status: 400 },
    );
  }

  if (!landmark) {
    return NextResponse.json(
      { error: 'Landmark description is required.' },
      { status: 400 },
    );
  }

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return NextResponse.json(
      { error: 'Latitude must be a valid number between -90 and 90.' },
      { status: 400 },
    );
  }

  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return NextResponse.json(
      { error: 'Longitude must be a valid number between -180 and 180.' },
      { status: 400 },
    );
  }

  if (!Number.isFinite(rawRadius) || rawRadius < 10 || rawRadius > 5000) {
    return NextResponse.json(
      { error: 'Geofence radius must be between 10m and 5000m.' },
      { status: 400 },
    );
  }

  const bin = addBin({
    name,
    landmark,
    lat,
    lng,
    radiusMeters: Math.round(rawRadius),
  });

  return NextResponse.json(
    { bin },
    { status: 201, headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function DELETE(request: NextRequest) {
  const id = request.nextUrl.searchParams.get('id')?.trim();
  if (!id) {
    return NextResponse.json(
      { success: false, error: 'Missing required query parameter: id' },
      { status: 400 },
    );
  }

  if (isSeedBin(id)) {
    return NextResponse.json(
      {
        success: false,
        error: 'Original FUOYE seed bins cannot be deleted.',
      },
      { status: 400 },
    );
  }

  const removed = deleteBin(id);
  if (!removed) {
    return NextResponse.json(
      { success: false, error: `Custom bin "${id}" not found.` },
      { status: 404 },
    );
  }

  return NextResponse.json(
    { success: true, id },
    { status: 200, headers: { 'Cache-Control': 'no-store' } },
  );
}
