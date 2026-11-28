'use client';

import { Check, X } from 'lucide-react';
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
    { label: 'PET bottle', ok: audit.is_pet_bottle },
    { label: 'Empty / crushed', ok: audit.is_empty_or_crushed },
    { label: 'At bin opening', ok: audit.in_bin_context },
  ];

  const confidencePercent = Math.round(audit.confidence * 100);

  return (
    <div
      className={`rounded-xl border p-3 text-left ${
        variant === 'approved'
          ? 'border-zinc-800 bg-zinc-950'
          : 'border-rose-500/25 bg-zinc-950'
      }`}
    >
      <div className="mb-2 flex items-center justify-between text-[11px]">
        <span className="font-medium text-zinc-400">Photo check</span>
        <span className="font-mono tabular-nums text-zinc-300">
          {confidencePercent}% conf
        </span>
      </div>

      <div className="divide-y divide-zinc-800/80 border-y border-zinc-800/80">
        {checks.map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-between py-1.5 text-xs"
          >
            <span className="text-zinc-300">{item.label}</span>
            <span
              className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                item.ok ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {item.ok ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Pass
                </>
              ) : (
                <>
                  <X className="h-3.5 w-3.5" />
                  Fail
                </>
              )}
            </span>
          </div>
        ))}
      </div>

      <p className="mt-2 text-xs leading-relaxed text-zinc-400">
        {audit.reason}
      </p>
    </div>
  );
}
