'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  Loader2,
  Phone,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { DEMO_USER_ID, formatTimestamp } from '@/components/client-utils';
import { ANTI_FRAUD_RULES, REWARD_CATALOG } from '@/lib/catalog';
import type {
  RedeemRewardResponse,
  RedemptionRecord,
  RewardItem,
  WalletSummary,
} from '@/lib/types';

function providerBadge(provider: RewardItem['provider']) {
  if (provider === 'MTN') {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-300';
  }
  if (provider === 'AIRTEL') {
    return 'border-rose-500/30 bg-rose-500/10 text-rose-300';
  }
  if (provider === 'COMMUNITY') {
    return 'border-sky-500/30 bg-sky-500/10 text-sky-300';
  }
  return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
}

export default function WalletPage() {
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<'dropoffs' | 'redemptions'>(
    'dropoffs',
  );

  // Redeem modal state
  const [selectedReward, setSelectedReward] = useState<RewardItem | null>(null);
  const [phoneNumber, setPhoneNumber] = useState<string>('');
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [isRedeeming, setIsRedeeming] = useState<boolean>(false);
  const [receiptModal, setReceiptModal] = useState<RedemptionRecord | null>(
    null,
  );
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Collapsible stage demo tools
  const [demoToolsOpen, setDemoToolsOpen] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [stageMessage, setStageMessage] = useState<string | null>(null);

  const loadWallet = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/wallet?userId=${encodeURIComponent(DEMO_USER_ID)}`,
        { cache: 'no-store' },
      );
      if (!res.ok) return;
      const data = (await res.json()) as WalletSummary;
      setWallet(data);
      setCooldownLeft(data.cooldownSecondsRemaining);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`/api/wallet?userId=${encodeURIComponent(DEMO_USER_ID)}`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? (res.json() as Promise<WalletSummary>) : null))
      .then((data) => {
        if (!active || !data) return;
        setWallet(data);
        setCooldownLeft(data.cooldownSecondsRemaining);
      })
      .catch(() => {
        // Ignore initial load error
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = setInterval(() => {
      setCooldownLeft((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownLeft]);

  const handleConfirmRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReward) return;

    const isDonation = selectedReward.type === 'DONATION';
    const normalizedPhone = phoneNumber.replace(/\s+/g, '');
    if (
      !isDonation &&
      !/^(?:\+?234|0)[789][01]\d{8}$/.test(normalizedPhone)
    ) {
      setRedeemError(
        'Enter a valid 11-digit Nigerian mobile number (e.g. 08031234567).',
      );
        return;
    }

    setRedeemError(null);
    setIsRedeeming(true);

    try {
      const res = await fetch('/api/wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: DEMO_USER_ID,
          rewardId: selectedReward.id,
          ...(!isDonation ? { phoneNumber: normalizedPhone } : {}),
        }),
      });

      const data = (await res.json()) as RedeemRewardResponse;
      if (!res.ok || !data.success || !data.receipt) {
        throw new Error(data.message || `HTTP ${res.status}`);
      }

      if (data.wallet) {
        setWallet(data.wallet);
        setCooldownLeft(data.wallet.cooldownSecondsRemaining);
      } else {
        await loadWallet();
      }

      setSelectedReward(null);
      setPhoneNumber('');
      setReceiptModal(data.receipt);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Redemption failed.';
      setRedeemError(msg);
    } finally {
      setIsRedeeming(false);
    }
  };

  const handleCopyVoucher = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleStageReset = async (fullReset: boolean) => {
    setIsResetting(true);
    setStageMessage(null);
    try {
      const res = await fetch('/api/admin/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: DEMO_USER_ID, fullReset }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        message?: string;
        wallet?: WalletSummary;
      };
      if (res.ok && data.wallet) {
        setWallet(data.wallet);
        setCooldownLeft(data.wallet.cooldownSecondsRemaining);
        setStageMessage(data.message || 'Reset complete.');
      }
    } catch {
      setStageMessage('Reset request failed.');
    } finally {
      setIsResetting(false);
    }
  };

  const points = wallet?.points ?? 80;
  const totalGrams = wallet?.totalGramsDiverted ?? 0;
  const dailyUsed = wallet?.dailyCountUsed ?? 0;
  const dailyCap = wallet?.dailyCap ?? ANTI_FRAUD_RULES.DAILY_BOTTLE_CAP;
  const rewards = wallet?.rewardCatalog ?? REWARD_CATALOG;
  const dropoffs = wallet?.dropoffs ?? [];
  const redemptions = wallet?.redemptions ?? [];

  return (
    <main className="mx-auto min-h-dvh max-w-md px-4 pb-24 pt-4">
      {/* Header */}
      <header className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-base font-semibold text-white">Wallet</h1>
          <p className="font-mono text-[11px] text-zinc-500">{DEMO_USER_ID}</p>
        </div>

        <button
          type="button"
          onClick={() => void loadWallet()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white"
        >
          <RefreshCw className="h-3 w-3" />
          Refresh
        </button>
      </header>

      {/* Ledger Balance */}
      <section className="mb-5 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
        <p className="text-[11px] text-zinc-400">Available points</p>
        <div className="mt-0.5 flex items-baseline gap-2">
          <span className="font-mono text-3xl font-bold tabular-nums text-white">
            {points}
          </span>
          <span className="text-xs text-zinc-400">pts · ≈ ₦{points}</span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-3 font-mono text-[11px] tabular-nums text-zinc-300">
          <span>{totalGrams}g recycled</span>
          <span className="text-zinc-600">•</span>
          <span>
            {dailyUsed}/{dailyCap} today
          </span>
          {cooldownLeft > 0 && (
            <>
              <span className="text-zinc-600">•</span>
              <span className="inline-flex items-center gap-1 text-rose-300">
                <Clock className="h-3 w-3" />
                {cooldownLeft}s cooldown
              </span>
            </>
          )}
        </div>
      </section>

      {/* Reward List */}
      <section className="mb-6 space-y-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
          Redeem Airtime, Data &amp; Donate
        </h2>

        <div className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900/40">
          {rewards.map((reward) => {
            const affordable = points >= reward.pointsCost;

            return (
              <div
                key={reward.id}
                className="flex items-center justify-between gap-3 p-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${providerBadge(
                        reward.provider,
                      )}`}
                    >
                      {reward.type === 'DONATION' ? 'DONATE' : reward.provider}
                    </span>
                    <h3 className="truncate text-sm font-medium text-white">
                      {reward.name}
                    </h3>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] tabular-nums text-zinc-400">
                    {reward.pointsCost} pts
                    {!affordable &&
                      ` · need ${reward.pointsCost - points} more`}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!affordable}
                  onClick={() => {
                    setRedeemError(null);
                    setSelectedReward(reward);
                  }}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    affordable
                      ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                      : 'cursor-not-allowed border border-zinc-800 bg-zinc-950 text-zinc-600'
                  }`}
                >
                  {reward.type === 'DONATION' ? 'Donate' : 'Redeem'}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Activity History */}
      <section className="mb-6 space-y-2.5">
        <div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-zinc-900/40 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('dropoffs')}
            className={`rounded-lg py-1.5 text-xs font-medium transition ${
              activeTab === 'dropoffs'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Drop-offs ({dropoffs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('redemptions')}
            className={`rounded-lg py-1.5 text-xs font-medium transition ${
              activeTab === 'redemptions'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Receipts ({redemptions.length})
          </button>
        </div>

        {activeTab === 'dropoffs' ? (
          dropoffs.length === 0 ? (
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/20 px-4 py-6 text-center text-xs text-zinc-500">
              No bottle drop-offs recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900/40">
              {dropoffs.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-white">
                      {item.brand}
                    </p>
                    <p className="truncate text-[11px] text-zinc-500">
                      {item.binName} · {formatTimestamp(item.timestamp)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-xs font-semibold tabular-nums text-emerald-400">
                      +{item.pointsAwarded} pts
                    </p>
                    <p className="font-mono text-[10px] tabular-nums text-zinc-500">
                      {item.weightGrams}g
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : redemptions.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/20 px-4 py-6 text-center text-xs text-zinc-500">
            No reward redemptions yet.
          </div>
        ) : (
          <div className="space-y-2">
            {redemptions.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-white">
                      {item.rewardName}
                    </p>
                    <p className="font-mono text-[11px] text-zinc-500">
                      {item.phoneNumber
                        ? `${item.phoneNumber} · ${formatTimestamp(item.timestamp)}`
                        : `Donation · ${formatTimestamp(item.timestamp)}`}
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-zinc-400">
                    -{item.pointsCost} pts
                  </span>
                </div>

                <div className="mt-2 flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5">
                  <span className="font-mono text-xs font-semibold text-emerald-300">
                    {item.voucherCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyVoucher(item.voucherCode)}
                    className="inline-flex items-center gap-1 text-[11px] text-zinc-300 hover:text-white"
                  >
                    {copiedCode === item.voucherCode ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Collapsible Demo Reset Drawer */}
      <footer className="rounded-xl border border-zinc-800/80 bg-zinc-900/30">
        <button
          type="button"
          onClick={() => setDemoToolsOpen((v) => !v)}
          className="flex w-full items-center justify-between px-3.5 py-2.5 text-left text-xs text-zinc-400 hover:text-zinc-200"
        >
          <span>Demo &amp; Cooldown Reset</span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${
              demoToolsOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {demoToolsOpen && (
          <div className="border-t border-zinc-800/80 p-3">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isResetting}
                onClick={() => void handleStageReset(false)}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 hover:border-zinc-700 disabled:opacity-50"
              >
                <RefreshCw className="h-3 w-3 text-emerald-400" />
                Clear Cooldown
              </button>
              <button
                type="button"
                disabled={isResetting}
                onClick={() => void handleStageReset(true)}
                className="flex items-center justify-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 hover:border-zinc-700 disabled:opacity-50"
              >
                <RotateCcw className="h-3 w-3 text-amber-400" />
                Reset to 80 pts
              </button>
            </div>
            {stageMessage && (
              <p className="mt-2 text-[11px] text-emerald-400">{stageMessage}</p>
            )}
          </div>
        )}
      </footer>

      {/* Reward Confirmation Modal */}
      {selectedReward && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-white">
                  {selectedReward.type === 'DONATION'
                    ? 'Confirm donation'
                    : selectedReward.name}
                </h3>
                <p className="font-mono text-xs text-zinc-400">
                  {selectedReward.pointsCost} pts
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedReward(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmRedeem} className="space-y-3.5">
              {selectedReward.type !== 'DONATION' && (
                <div>
                  <label
                    htmlFor="redeem-phone"
                    className="mb-1 block text-xs text-zinc-300"
                  >
                    Phone number
                  </label>
                  <div className="relative">
                    <Phone className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
                    <input
                      id="redeem-phone"
                      type="tel"
                      inputMode="tel"
                      required
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value)}
                      placeholder="08031234567"
                      className="w-full rounded-lg border border-zinc-700 bg-zinc-950 py-2 pl-9 pr-3 font-mono text-sm text-white placeholder-zinc-500 outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>
              )}

              {selectedReward.type === 'DONATION' && (
                <p className="text-xs leading-relaxed text-zinc-300">
                  Your points will be deducted and a donation receipt will be
                  added to your wallet. No phone number is needed.
                </p>
              )}

              {redeemError && (
                <p className="text-xs text-rose-400">{redeemError}</p>
              )}

              <button
                type="submit"
                disabled={isRedeeming}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {isRedeeming ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Processing...
                  </>
                ) : (
                  selectedReward.type === 'DONATION'
                    ? `Donate (${selectedReward.pointsCost} pts)`
                    : `Confirm (${selectedReward.pointsCost} pts)`
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Voucher Receipt Modal */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 sm:items-center">
          <div className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-medium text-emerald-400">
                {receiptModal.phoneNumber ? 'Voucher ready' : 'Donation recorded'}
              </span>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <h3 className="text-base font-semibold text-white">
              {receiptModal.rewardName}
            </h3>
            {receiptModal.phoneNumber && (
              <p className="font-mono text-xs text-zinc-400">
                {receiptModal.phoneNumber}
              </p>
            )}

            <div className="my-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-center">
              <p className="font-mono text-xl font-bold tracking-wider text-emerald-300">
                {receiptModal.voucherCode}
              </p>
              <button
                type="button"
                onClick={() => void handleCopyVoucher(receiptModal.voucherCode)}
                className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:border-zinc-700"
              >
                {copiedCode === receiptModal.voucherCode ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy code
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setReceiptModal(null)}
              className="w-full rounded-lg bg-zinc-800 py-2 text-xs font-medium text-white hover:bg-zinc-700"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
