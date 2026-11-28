'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Gift,
  Leaf,
  Loader2,
  Phone,
  Recycle,
  RefreshCw,
  RotateCcw,
  Ticket,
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

function providerAccent(provider: RewardItem['provider']) {
  if (provider === 'MTN') {
    return 'border-amber-500/30 bg-amber-500/15 text-amber-300';
  }
  if (provider === 'AIRTEL') {
    return 'border-rose-500/30 bg-rose-500/15 text-rose-300';
  }
  return 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300';
}

export default function WalletPage() {
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState<number>(0);
  const [activeTab, setActiveTab] = useState<'dropoffs' | 'redemptions'>(
    'dropoffs',
  );

  // Redeem flow modals
  const [selectedReward, setSelectedReward] = useState<RewardItem | null>(null);
  const [phoneNumber, setPhoneNumber] = useState<string>('');
  const [redeemError, setRedeemError] = useState<string | null>(null);
  const [isRedeeming, setIsRedeeming] = useState<boolean>(false);
  const [receiptModal, setReceiptModal] = useState<RedemptionRecord | null>(
    null,
  );
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Stage reset controls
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

    const cleanedPhone = phoneNumber.trim();
    if (cleanedPhone.length < 7) {
      setRedeemError('Enter a valid Nigerian mobile number (e.g. 08031234567).');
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
          phoneNumber: cleanedPhone,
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
      // Clipboard fallback ignored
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
        setStageMessage(data.message || 'Demo state updated.');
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
    <main className="mx-auto min-h-dvh max-w-md px-4 pb-24 pt-5">
      {/* Header */}
      <header className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-lg font-bold tracking-tight text-white">
            Student Wallet
          </h1>
          <p className="font-mono text-[11px] text-zinc-400">@{DEMO_USER_ID}</p>
        </div>

        <button
          type="button"
          onClick={() => void loadWallet()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:text-white"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Sync
        </button>
      </header>

      {/* Balance Card */}
      <section className="relative mb-6 overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900/70 p-5 shadow-xl">
        <div className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-blue-500/10 blur-2xl" />

        <p className="text-xs font-medium uppercase tracking-wider text-zinc-400">
          Redeemable Points
        </p>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="font-mono text-4xl font-bold tracking-tight tabular-nums text-white">
            {points}
          </span>
          <span className="text-sm font-semibold text-emerald-400">pts</span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950 px-3 py-1 font-mono text-xs tabular-nums text-zinc-200">
            <Leaf className="h-3.5 w-3.5 text-emerald-400" />
            {totalGrams}g PET diverted
          </span>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-950 px-3 py-1 font-mono text-xs tabular-nums text-zinc-200">
            {dailyUsed}/{dailyCap} today
          </span>

          {cooldownLeft > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/15 px-3 py-1 font-mono text-xs font-semibold tabular-nums text-rose-300">
              <Clock className="h-3.5 w-3.5" />
              {cooldownLeft}s cooldown
            </span>
          )}
        </div>
      </section>

      {/* Redeem Rewards Grid */}
      <section className="mb-6 space-y-3">
        <div className="flex items-center gap-2">
          <Gift className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">
            Instant Airtime &amp; Campus Data
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {rewards.map((reward) => {
            const affordable = points >= reward.pointsCost;

            return (
              <div
                key={reward.id}
                className="flex flex-col justify-between rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5"
              >
                <div>
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-bold ${providerAccent(
                        reward.provider,
                      )}`}
                    >
                      {reward.provider}
                    </span>
                    <span className="font-mono text-xs font-bold tabular-nums text-zinc-200">
                      {reward.pointsCost} pts
                    </span>
                  </div>

                  <h3 className="mt-2.5 text-sm font-semibold leading-snug text-white">
                    {reward.name}
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                    {reward.description}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!affordable}
                  onClick={() => {
                    setRedeemError(null);
                    setSelectedReward(reward);
                  }}
                  className={`mt-3.5 w-full rounded-xl px-3 py-2 text-xs font-semibold transition ${
                    affordable
                      ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                      : 'cursor-not-allowed border border-zinc-800 bg-zinc-950 text-zinc-500'
                  }`}
                >
                  {affordable
                    ? 'Redeem'
                    : `Need ${reward.pointsCost - points} more`}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Activity Feed Tabs */}
      <section className="mb-6 space-y-3">
        <div className="grid grid-cols-2 gap-1 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-1">
          <button
            type="button"
            onClick={() => setActiveTab('dropoffs')}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              activeTab === 'dropoffs'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Drop-Offs ({dropoffs.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('redemptions')}
            className={`rounded-xl py-2 text-xs font-semibold transition ${
              activeTab === 'redemptions'
                ? 'bg-zinc-800 text-white'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Vouchers ({redemptions.length})
          </button>
        </div>

        {activeTab === 'dropoffs' ? (
          dropoffs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 px-4 py-8 text-center text-xs text-zinc-400">
              No verified drop-offs yet. Scan a bottle at any FUOYE bin to earn
              points!
            </div>
          ) : (
            <div className="space-y-2.5">
              {dropoffs.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                      <Recycle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-white">
                        {item.brand}
                      </p>
                      <p className="truncate text-[11px] text-zinc-400">
                        {item.binName} • {formatTimestamp(item.timestamp)}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-mono text-xs font-bold tabular-nums text-emerald-400">
                      +{item.pointsAwarded} pts
                    </p>
                    <p className="font-mono text-[10px] tabular-nums text-zinc-500">
                      {item.weightGrams}g PET
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : redemptions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/40 px-4 py-8 text-center text-xs text-zinc-400">
            No vouchers redeemed yet. Earn 100 pts to claim instant airtime!
          </div>
        ) : (
          <div className="space-y-2.5">
            {redemptions.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-white">
                      {item.rewardName}
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      {item.phoneNumber} • {formatTimestamp(item.timestamp)}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-zinc-300">
                    -{item.pointsCost} pts
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2">
                  <span className="font-mono text-xs font-bold tracking-wider text-emerald-300">
                    {item.voucherCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyVoucher(item.voucherCode)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-zinc-300 hover:text-white"
                  >
                    {copiedCode === item.voucherCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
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

      {/* Stage Demo Controls Footer */}
      <footer className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-3.5">
        <p className="mb-2.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
          Stage Demo Controls
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={isResetting}
            onClick={() => void handleStageReset(false)}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-[11px] font-semibold text-zinc-200 transition hover:border-emerald-500/40 disabled:opacity-50"
          >
            <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
            Reset Cooldown &amp; QR
          </button>
          <button
            type="button"
            disabled={isResetting}
            onClick={() => void handleStageReset(true)}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2 text-[11px] font-semibold text-zinc-200 transition hover:border-rose-500/40 disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
            Full Demo Reset
          </button>
        </div>
        {stageMessage && (
          <p className="mt-2 text-[11px] text-emerald-300">{stageMessage}</p>
        )}
      </footer>

      {/* Phone Number Input Modal */}
      {selectedReward && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
          <div className="w-full max-w-sm rounded-3xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
                  Confirm Redemption
                </span>
                <h3 className="mt-0.5 text-base font-bold text-white">
                  {selectedReward.name}
                </h3>
                <p className="font-mono text-xs text-zinc-400">
                  Cost: {selectedReward.pointsCost} pts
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

            <form onSubmit={handleConfirmRedeem} className="space-y-4">
              <div>
                <label
                  htmlFor="redeem-phone"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  Nigerian Phone Number
                </label>
                <div className="relative">
                  <Phone className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-500" />
                  <input
                    id="redeem-phone"
                    type="tel"
                    inputMode="tel"
                    required
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="0803 123 4567"
                    className="w-full rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 pl-9 pr-3 font-mono text-sm text-white placeholder-zinc-500 outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              {redeemError && (
                <p className="text-xs text-rose-400">{redeemError}</p>
              )}

              <button
                type="submit"
                disabled={isRedeeming}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                {isRedeeming ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Issuing Voucher...
                  </>
                ) : (
                  <>
                    <Ticket className="h-4 w-4" />
                    Redeem for {selectedReward.pointsCost} pts
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Digital Voucher Receipt Modal */}
      {receiptModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
          <div className="w-full max-w-sm rounded-3xl border border-emerald-500/40 bg-zinc-900 p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                <Check className="h-3.5 w-3.5" />
                Voucher Issued
              </span>
              <button
                type="button"
                onClick={() => setReceiptModal(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <h3 className="text-lg font-bold text-white">
              {receiptModal.rewardName}
            </h3>
            <p className="mt-0.5 text-xs text-zinc-400">
              Recipient:{' '}
              <span className="font-mono text-zinc-200">
                {receiptModal.phoneNumber}
              </span>
            </p>

            <div className="my-4 rounded-2xl border border-emerald-500/30 bg-zinc-950 p-4 text-center">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Digital Voucher Code
              </p>
              <p className="mt-1 font-mono text-2xl font-bold tracking-wider text-emerald-300">
                {receiptModal.voucherCode}
              </p>
              <button
                type="button"
                onClick={() => void handleCopyVoucher(receiptModal.voucherCode)}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-900 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:border-emerald-500/40"
              >
                {copiedCode === receiptModal.voucherCode ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copied to Clipboard
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Code
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setReceiptModal(null)}
              className="w-full rounded-xl bg-zinc-800 py-2.5 text-xs font-semibold text-white hover:bg-zinc-700"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </main>
  );
}
