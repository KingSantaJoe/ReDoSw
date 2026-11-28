import { NextRequest, NextResponse } from 'next/server';
import { endDropoffSession } from '@/lib/store';

export async function POST(request: NextRequest) {
  let payload: { sessionId?: unknown };
  try {
    payload = (await request.json()) as { sessionId?: unknown };
  } catch {
    return NextResponse.json(
      { success: false, message: 'Invalid JSON request body.' },
      { status: 400 },
    );
  }

  const sessionId =
    typeof payload.sessionId === 'string' ? payload.sessionId.trim() : '';
  if (!sessionId) {
    return NextResponse.json(
      { success: false, message: 'Missing required field: sessionId.' },
      { status: 400 },
    );
  }

  const summary = endDropoffSession(sessionId);
  if (!summary) {
    return NextResponse.json(
      { success: false, message: 'Drop-off session was not found.' },
      { status: 404 },
    );
  }

  return NextResponse.json(
    { success: true, summary },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
