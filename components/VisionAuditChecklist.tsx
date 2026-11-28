'use client';

import { CheckCircle2, XCircle } from 'lucide-react';
import type { VisionCheckResult } from '@/lib/types';

interface VisionAuditChecklistProps {
  audit: VisionCheckResult;
  variant?: 'approved' | 'rejected';
}

export function VisionAuditChecklist({
  audit,
  variant = 'approved',
}: VisionAuditChecklistProps) {
  const checks = [
    { label: 'PET Bottle', ok: audit.is_pet_bottle },
    { label: 'Empty / Crushed', ok: audit.is_empty_or_crushed },
    { label: 'In Bin Context', ok: audit.in_bin_context },
  ];

  const confidencePercent = Math.round(audit.confidence * 100);

  return (
    <div
      className={`rounded-2xl border p-3.5 text-left ${
        variant === 'approved'
          ? 'border-emerald-500/25 bg-zinc-950/70'
          : 'border-rose-500/25 bg-zinc-950/70'
      }`}
    >
      <div className="mb-2.5 flex items-center justify-between text-xs">
        <span className="font-semibold uppercase tracking-wider text-zinc-400">
          Gemma 4 Vision Audit
        </span>
        <span className="rounded-md border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono tabular-nums text-zinc-200">
          {confidencePercent}% confidence
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {checks.map((item) => (
          <div
            key={item.label}
            className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-center text-[11px] font-medium ${
              item.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {item.ok ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            ) : (
              <XCircle className="h-4 w-4 text-rose-400" />
            )}
            <span>{item.label}</span>
          </div>
        ))}
      </div>

      <p className="mt-2.5 text-xs leading-relaxed text-zinc-300">
        {audit.reason}
      </p>
    </div>
  );
}
