import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ANTI_FRAUD_RULES,
  FUOYE_BINS,
  REWARD_CATALOG,
  getRewardById,
} from './catalog';
import type {
  BottleSKU,
  DropoffRecord,
  HotspotBin,
  RedemptionRecord,
  VisionCheckResult,
  WalletSummary,
} from './types';

export interface UserState {
  userId: string;
  points: number;
  totalGramsDiverted: number;
  lastDropoffAt: number | null;
  dropoffs: DropoffRecord[];
  redemptions: RedemptionRecord[];
}

interface DatabaseSchema {
  users: Record<string, UserState>;
  usedQrKeys: string[];
  bins: HotspotBin[];
}

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'db.json');
const DEFAULT_USER_ID = 'demo-student';
const DEMO_STARTING_POINTS = 80;
const WAT_OFFSET_MS = 60 * 60 * 1000;
const SEED_BIN_IDS = new Set(FUOYE_BINS.map((bin) => bin.id));

function cloneSeedBins(): HotspotBin[] {
  return FUOYE_BINS.map((bin) => ({ ...bin }));
}

function createInitialUser(userId: string): UserState {
  return {
    userId,
    points: userId === DEFAULT_USER_ID ? DEMO_STARTING_POINTS : 0,
    totalGramsDiverted: 0,
    lastDropoffAt: null,
    dropoffs: [],
    redemptions: [],
  };
}

function createInitialDb(): DatabaseSchema {
  return {
    users: {
      [DEFAULT_USER_ID]: createInitialUser(DEFAULT_USER_ID),
    },
    usedQrKeys: [],
    bins: cloneSeedBins(),
  };
}

function writeDb(db: DatabaseSchema): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const serialized = JSON.stringify(db, null, 2);
  const tempPath = `${DB_PATH}.tmp`;
  try {
    fs.writeFileSync(tempPath, serialized, 'utf8');
    fs.renameSync(tempPath, DB_PATH);
  } catch {
    // Fallback for transient Windows file locks during rename
    fs.writeFileSync(DB_PATH, serialized, 'utf8');
  }
}

function readDb(): DatabaseSchema {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_PATH)) {
    const initial = createInitialDb();
    writeDb(initial);
    return initial;
  }

  try {
    const raw = fs.readFileSync(DB_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    const hasBins = Array.isArray(parsed.bins) && parsed.bins.length > 0;
    const db: DatabaseSchema = {
      users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
      usedQrKeys: Array.isArray(parsed.usedQrKeys) ? parsed.usedQrKeys : [],
      bins: hasBins ? (parsed.bins as HotspotBin[]) : cloneSeedBins(),
    };
    let dirty = !hasBins;
    if (!db.users[DEFAULT_USER_ID]) {
      db.users[DEFAULT_USER_ID] = createInitialUser(DEFAULT_USER_ID);
      dirty = true;
    }
    if (dirty) {
      writeDb(db);
    }
    return db;
  } catch {
    const initial = createInitialDb();
    writeDb(initial);
    return initial;
  }
}

function ensureUser(db: DatabaseSchema, userId: string): UserState {
  const normalizedId = userId.trim() || DEFAULT_USER_ID;
  if (!db.users[normalizedId]) {
    db.users[normalizedId] = createInitialUser(normalizedId);
    writeDb(db);
  }
  return db.users[normalizedId];
}

export function getWatDateKey(timestampMs: number = Date.now()): string {
  return new Date(timestampMs + WAT_OFFSET_MS).toISOString().slice(0, 10);
}

function countTodayDropoffs(dropoffs: DropoffRecord[], nowMs: number = Date.now()): number {
  const todayWat = getWatDateKey(nowMs);
  return dropoffs.filter((item) => {
    const parsedMs = Date.parse(item.timestamp);
    if (Number.isNaN(parsedMs)) {
      return false;
    }
    return getWatDateKey(parsedMs) === todayWat;
  }).length;
}

function getCooldownRemainingSeconds(
  lastDropoffAt: number | null,
  nowMs: number = Date.now(),
): number {
  if (!lastDropoffAt) {
    return 0;
  }
  const cooldownMs = ANTI_FRAUD_RULES.COOLDOWN_SECONDS * 1000;
  const remainingMs = cooldownMs - (nowMs - lastDropoffAt);
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

export interface UserSnapshot {
  user: UserState;
  dailyCountUsed: number;
  dailyCap: number;
  cooldownSecondsRemaining: number;
}

export function getUserSnapshot(userId: string = DEFAULT_USER_ID): UserSnapshot {
  const db = readDb();
  const user = ensureUser(db, userId);
  const nowMs = Date.now();
  return {
    user,
    dailyCountUsed: countTodayDropoffs(user.dropoffs, nowMs),
    dailyCap: ANTI_FRAUD_RULES.DAILY_BOTTLE_CAP,
    cooldownSecondsRemaining: getCooldownRemainingSeconds(user.lastDropoffAt, nowMs),
  };
}

export function buildQrReplayKey(binId: string, qrToken: string): string {
  return `${binId.trim()}:${qrToken.trim().toLowerCase()}`;
}

export function isQrReplayed(binId: string, qrToken: string): boolean {
  const db = readDb();
  return db.usedQrKeys.includes(buildQrReplayKey(binId, qrToken));
}

export function recordDropoff(params: {
  userId: string;
  bin: HotspotBin;
  sku: BottleSKU;
  qrToken: string;
  visionAudit: VisionCheckResult;
}): UserSnapshot {
  const db = readDb();
  const user = ensureUser(db, params.userId);
  const nowMs = Date.now();
  const qrKey = buildQrReplayKey(params.bin.id, params.qrToken);

  if (!db.usedQrKeys.includes(qrKey)) {
    db.usedQrKeys.push(qrKey);
  }

  const record: DropoffRecord = {
    id: `DRP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId: user.userId,
    binId: params.bin.id,
    binName: params.bin.name,
    barcode: params.sku.barcode,
    brand: params.sku.brand,
    pointsAwarded: params.sku.points,
    weightGrams: params.sku.weightGrams,
    timestamp: new Date(nowMs).toISOString(),
    visionAudit: params.visionAudit,
  };

  user.points += params.sku.points;
  user.totalGramsDiverted += params.sku.weightGrams;
  user.lastDropoffAt = nowMs;
  user.dropoffs.unshift(record);

  writeDb(db);

  return {
    user,
    dailyCountUsed: countTodayDropoffs(user.dropoffs, nowMs),
    dailyCap: ANTI_FRAUD_RULES.DAILY_BOTTLE_CAP,
    cooldownSecondsRemaining: ANTI_FRAUD_RULES.COOLDOWN_SECONDS,
  };
}

export function getWalletSummary(userId: string = DEFAULT_USER_ID): WalletSummary {
  const snapshot = getUserSnapshot(userId);
  return {
    userId: snapshot.user.userId,
    points: snapshot.user.points,
    totalGramsDiverted: snapshot.user.totalGramsDiverted,
    dailyCountUsed: snapshot.dailyCountUsed,
    dailyCap: snapshot.dailyCap,
    cooldownSecondsRemaining: snapshot.cooldownSecondsRemaining,
    dropoffs: snapshot.user.dropoffs,
    redemptions: snapshot.user.redemptions,
    rewardCatalog: REWARD_CATALOG,
  };
}

function generateVoucherCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let part1 = '';
  let part2 = '';
  for (let i = 0; i < 4; i++) {
    part1 += chars[bytes[i] % chars.length];
    part2 += chars[bytes[i + 4] % chars.length];
  }
  return `RDSW-${part1}-${part2}`;
}

export function redeemUserReward(params: {
  userId?: string;
  rewardId: string;
  phoneNumber: string;
}):
  | { ok: true; receipt: RedemptionRecord; wallet: WalletSummary }
  | { ok: false; error: string; statusCode: number } {
  const targetUserId = (params.userId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
  const reward = getRewardById(params.rewardId);
  if (!reward) {
    return { ok: false, error: 'Selected reward does not exist.', statusCode: 404 };
  }

  const sanitizedPhone = params.phoneNumber.trim();
  if (sanitizedPhone.length < 7) {
    return {
      ok: false,
      error: 'Please provide a valid phone number for airtime or data delivery.',
      statusCode: 400,
    };
  }

  const db = readDb();
  const user = ensureUser(db, targetUserId);

  if (user.points < reward.pointsCost) {
    return {
      ok: false,
      error: `Insufficient points. Need ${reward.pointsCost} pts, current balance is ${user.points} pts.`,
      statusCode: 400,
    };
  }

  const receipt: RedemptionRecord = {
    id: `RDM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId: user.userId,
    rewardId: reward.id,
    rewardName: reward.name,
    pointsCost: reward.pointsCost,
    phoneNumber: sanitizedPhone,
    voucherCode: generateVoucherCode(),
    timestamp: new Date().toISOString(),
  };

  user.points -= reward.pointsCost;
  user.redemptions.unshift(receipt);
  writeDb(db);

  return {
    ok: true,
    receipt,
    wallet: getWalletSummary(user.userId),
  };
}

export function isSeedBin(binId: string): boolean {
  return SEED_BIN_IDS.has(binId.trim());
}

export function getAllBins(): HotspotBin[] {
  const db = readDb();
  return db.bins;
}

export function getStoredBinById(binId: string): HotspotBin | undefined {
  const normalized = binId.trim();
  if (!normalized) {
    return undefined;
  }
  const db = readDb();
  return db.bins.find((bin) => bin.id === normalized);
}

export function addBin(input: {
  name: string;
  landmark: string;
  lat: number;
  lng: number;
  radiusMeters?: number;
}): HotspotBin {
  const db = readDb();
  const maxIndex = db.bins.reduce((highest, bin) => {
    const match = /^BIN-FUOYE-(\d+)$/.exec(bin.id);
    if (!match) return highest;
    const num = Number.parseInt(match[1], 10);
    return Number.isFinite(num) ? Math.max(highest, num) : highest;
  }, 3);

  const nextId = `BIN-FUOYE-${String(maxIndex + 1).padStart(2, '0')}`;
  const newBin: HotspotBin = {
    id: nextId,
    name: input.name.trim(),
    landmark: input.landmark.trim(),
    lat: input.lat,
    lng: input.lng,
    radiusMeters: input.radiusMeters ?? 60,
    status: 'ACTIVE',
  };

  db.bins.push(newBin);
  writeDb(db);
  return newBin;
}

export function deleteBin(binId: string): boolean {
  const normalized = binId.trim();
  if (!normalized || SEED_BIN_IDS.has(normalized)) {
    return false;
  }
  const db = readDb();
  const index = db.bins.findIndex((bin) => bin.id === normalized);
  if (index === -1) {
    return false;
  }
  db.bins.splice(index, 1);
  writeDb(db);
  return true;
}

export function resetDemoState(params?: {
  userId?: string;
  fullReset?: boolean;
  resetBins?: boolean;
}): WalletSummary {
  const targetUserId = (params?.userId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
  const db = readDb();
  const user = ensureUser(db, targetUserId);

  db.usedQrKeys = [];
  user.lastDropoffAt = null;

  if (params?.fullReset) {
    db.users[targetUserId] = createInitialUser(targetUserId);
  }

  if (params?.resetBins) {
    db.bins = cloneSeedBins();
  }

  writeDb(db);
  return getWalletSummary(targetUserId);
}
