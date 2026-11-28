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
  BinActivityEvent,
  BottleSKU,
  DropoffSession,
  DropoffSessionSummary,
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
  usedPhotoHashes: string[];
  usedPhotoHashesByUser: Record<string, string[]>;
  dropoffSessions: Record<string, DropoffSession>;
  binEvents: Record<string, BinActivityEvent>;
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
    usedPhotoHashes: [],
    usedPhotoHashesByUser: {},
    dropoffSessions: {},
    binEvents: {},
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
      usedPhotoHashes: Array.isArray(parsed.usedPhotoHashes)
        ? parsed.usedPhotoHashes
        : [],
      usedPhotoHashesByUser:
        parsed.usedPhotoHashesByUser &&
        typeof parsed.usedPhotoHashesByUser === 'object'
          ? parsed.usedPhotoHashesByUser
          : {},
      dropoffSessions:
        parsed.dropoffSessions && typeof parsed.dropoffSessions === 'object'
          ? parsed.dropoffSessions
          : {},
      binEvents:
        parsed.binEvents && typeof parsed.binEvents === 'object'
          ? parsed.binEvents
          : {},
      bins: hasBins ? (parsed.bins as HotspotBin[]) : cloneSeedBins(),
    };
    let dirty =
      !hasBins ||
      !Array.isArray(parsed.usedPhotoHashes) ||
      !parsed.usedPhotoHashesByUser ||
      !parsed.dropoffSessions ||
      !parsed.binEvents;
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

function isPhotoHashUsed(
  db: DatabaseSchema,
  hash: string,
  userId?: string,
): boolean {
  return (
    db.usedPhotoHashes.includes(hash) ||
    (userId ? db.usedPhotoHashesByUser[userId]?.includes(hash) === true : false)
  );
}

function savePhotoHash(db: DatabaseSchema, hash: string, userId: string): void {
  if (!db.usedPhotoHashes.includes(hash)) {
    db.usedPhotoHashes.push(hash);
  }
  const userHashes = db.usedPhotoHashesByUser[userId] ?? [];
  if (!userHashes.includes(hash)) {
    userHashes.push(hash);
  }
  db.usedPhotoHashesByUser[userId] = userHashes;
}

export function hasUsedPhotoHash(hash: string, userId?: string): boolean {
  return isPhotoHashUsed(readDb(), hash, userId);
}

export function markPhotoHashUsed(hash: string, userId = DEFAULT_USER_ID): void {
  const normalizedHash = hash.trim();
  if (!normalizedHash) return;

  const db = readDb();
  savePhotoHash(db, normalizedHash, userId);
  writeDb(db);
}

export class PhotoHashAlreadyUsedError extends Error {
  constructor() {
    super('Photo hash has already been used.');
    this.name = 'PhotoHashAlreadyUsedError';
  }
}

export type StartDropoffSessionResult =
  | { ok: true; session: DropoffSession; snapshot: UserSnapshot }
  | {
      ok: false;
      errorCode:
        | 'QR_REPLAYED'
        | 'COOLDOWN_ACTIVE'
        | 'DAILY_CAP_REACHED'
        | 'SESSION_ACTIVE';
      snapshot: UserSnapshot;
    };

export function startDropoffSession(params: {
  userId: string;
  binId: string;
  qrToken: string;
}): StartDropoffSessionResult {
  const db = readDb();
  const user = ensureUser(db, params.userId);
  const nowMs = Date.now();
  let expiredSessionUpdated = false;

  for (const session of Object.values(db.dropoffSessions)) {
    if (
      session.userId === user.userId &&
      session.status === 'active' &&
      (nowMs >= session.expiresAt || nowMs >= session.hardExpiresAt)
    ) {
      session.status = 'expired';
      expiredSessionUpdated = true;
    }
  }

  const snapshot = (): UserSnapshot => ({
    user,
    dailyCountUsed: countTodayDropoffs(user.dropoffs, nowMs),
    dailyCap: ANTI_FRAUD_RULES.DAILY_BOTTLE_CAP,
    cooldownSecondsRemaining: getCooldownRemainingSeconds(
      user.lastDropoffAt,
      nowMs,
    ),
  });
  const fail = (
    errorCode: Extract<StartDropoffSessionResult, { ok: false }>['errorCode'],
  ): StartDropoffSessionResult => {
    if (expiredSessionUpdated) {
      writeDb(db);
    }
    return { ok: false, errorCode, snapshot: snapshot() };
  };

  if (
    Object.values(db.dropoffSessions).some(
      (session) => session.userId === user.userId && session.status === 'active',
    )
  ) {
    return fail('SESSION_ACTIVE');
  }

  const qrKey = buildQrReplayKey(params.binId, params.qrToken);
  if (db.usedQrKeys.includes(qrKey)) {
    return fail('QR_REPLAYED');
  }

  const currentSnapshot = snapshot();
  if (currentSnapshot.cooldownSecondsRemaining > 0) {
    return fail('COOLDOWN_ACTIVE');
  }
  if (currentSnapshot.dailyCountUsed >= currentSnapshot.dailyCap) {
    return fail('DAILY_CAP_REACHED');
  }

  let sessionId = '';
  do {
    sessionId = crypto.randomBytes(32).toString('base64url');
  } while (db.dropoffSessions[sessionId]);

  const session: DropoffSession = {
    sessionId,
    userId: user.userId,
    binId: params.binId,
    createdAt: nowMs,
    expiresAt:
      nowMs + ANTI_FRAUD_RULES.SESSION_IDLE_TTL_SECONDS * 1000,
    hardExpiresAt:
      nowMs + ANTI_FRAUD_RULES.SESSION_MAX_LIFETIME_SECONDS * 1000,
    bottlesAccepted: 0,
    maxBottles: Math.min(
      ANTI_FRAUD_RULES.SESSION_MAX_BOTTLES,
      currentSnapshot.dailyCap - currentSnapshot.dailyCountUsed,
    ),
    pointsEarned: 0,
    gramsEarned: 0,
    status: 'active',
  };

  db.usedQrKeys.push(qrKey);
  db.dropoffSessions[sessionId] = session;
  user.lastDropoffAt = nowMs;
  writeDb(db);

  return {
    ok: true,
    session,
    snapshot: {
      user,
      dailyCountUsed: currentSnapshot.dailyCountUsed,
      dailyCap: currentSnapshot.dailyCap,
      cooldownSecondsRemaining: ANTI_FRAUD_RULES.COOLDOWN_SECONDS,
    },
  };
}

export function getDropoffSession(sessionId: string): DropoffSession | undefined {
  const db = readDb();
  const session = db.dropoffSessions[sessionId];
  if (
    session?.status === 'active' &&
    (Date.now() >= session.expiresAt || Date.now() >= session.hardExpiresAt)
  ) {
    session.status = 'expired';
    writeDb(db);
  }
  return session;
}

export type RecordSessionDropoffResult =
  | {
      ok: true;
      session: DropoffSession;
      snapshot: UserSnapshot;
    }
  | {
      ok: false;
      errorCode:
        | 'DUPLICATE_PHOTO'
        | 'DAILY_CAP_REACHED'
        | 'SESSION_EXPIRED'
        | 'SESSION_LIMIT_REACHED';
      snapshot: UserSnapshot;
    };

export function recordSessionDropoff(params: {
  sessionId: string;
  sku: BottleSKU;
  photoHash: string;
  visionAudit: VisionCheckResult;
}): RecordSessionDropoffResult {
  const db = readDb();
  const session = db.dropoffSessions[params.sessionId];
  const nowMs = Date.now();
  if (!session) {
    const user = ensureUser(db, DEFAULT_USER_ID);
    return {
      ok: false,
      errorCode: 'SESSION_EXPIRED',
      snapshot: {
        user,
        dailyCountUsed: countTodayDropoffs(user.dropoffs, nowMs),
        dailyCap: ANTI_FRAUD_RULES.DAILY_BOTTLE_CAP,
        cooldownSecondsRemaining: getCooldownRemainingSeconds(
          user.lastDropoffAt,
          nowMs,
        ),
      },
    };
  }

  const user = ensureUser(db, session.userId);
  const snapshotFor = (): UserSnapshot => ({
    user,
    dailyCountUsed: countTodayDropoffs(user.dropoffs, nowMs),
    dailyCap: ANTI_FRAUD_RULES.DAILY_BOTTLE_CAP,
    cooldownSecondsRemaining: getCooldownRemainingSeconds(
      user.lastDropoffAt,
      nowMs,
    ),
  });

  if (
    session.status !== 'active' ||
    nowMs >= session.expiresAt ||
    nowMs >= session.hardExpiresAt
  ) {
    if (session?.status === 'active') {
      session.status = 'expired';
      writeDb(db);
    }
    return {
      ok: false,
      errorCode: 'SESSION_EXPIRED',
      snapshot: snapshotFor(),
    };
  }

  if (isPhotoHashUsed(db, params.photoHash, user.userId)) {
    return {
      ok: false,
      errorCode: 'DUPLICATE_PHOTO',
      snapshot: snapshotFor(),
    };
  }

  const dailyCountUsed = countTodayDropoffs(user.dropoffs, nowMs);
  if (dailyCountUsed >= ANTI_FRAUD_RULES.DAILY_BOTTLE_CAP) {
    return {
      ok: false,
      errorCode: 'DAILY_CAP_REACHED',
      snapshot: snapshotFor(),
    };
  }
  if (session.bottlesAccepted >= session.maxBottles) {
    return {
      ok: false,
      errorCode: 'SESSION_LIMIT_REACHED',
      snapshot: snapshotFor(),
    };
  }

  const bin = db.bins.find((item) => item.id === session.binId);
  if (!bin) {
    throw new Error(`Session references unknown bin: ${session.binId}`);
  }

  const record: DropoffRecord = {
    id: `DRP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    userId: user.userId,
    binId: bin.id,
    binName: bin.name,
    barcode: params.sku.barcode,
    brand: params.sku.brand,
    pointsAwarded: params.sku.points,
    weightGrams: params.sku.weightGrams,
    timestamp: new Date(nowMs).toISOString(),
    sessionId: session.sessionId,
    visionAudit: params.visionAudit,
  };

  user.points += params.sku.points;
  user.totalGramsDiverted += params.sku.weightGrams;
  user.lastDropoffAt = nowMs;
  user.dropoffs.unshift(record);
  session.bottlesAccepted += 1;
  session.pointsEarned += params.sku.points;
  session.gramsEarned += params.sku.weightGrams;
  session.expiresAt = Math.min(
    nowMs + ANTI_FRAUD_RULES.SESSION_IDLE_TTL_SECONDS * 1000,
    session.hardExpiresAt,
  );
  savePhotoHash(db, params.photoHash, user.userId);
  db.binEvents[bin.id] = {
    type: 'accepted',
    timestamp: new Date(nowMs).toISOString(),
    points: params.sku.points,
  };
  writeDb(db);

  return {
    ok: true,
    session,
    snapshot: snapshotFor(),
  };
}

export function endDropoffSession(
  sessionId: string,
): DropoffSessionSummary | undefined {
  const db = readDb();
  const session = db.dropoffSessions[sessionId];
  if (!session) {
    return undefined;
  }
  if (session.status === 'active') {
    const nowMs = Date.now();
    session.status =
      nowMs >= session.expiresAt || nowMs >= session.hardExpiresAt
        ? 'expired'
        : 'ended';
    writeDb(db);
  }
  return {
    bottles: session.bottlesAccepted,
    points: session.pointsEarned,
    grams: session.gramsEarned,
  };
}

export function recordBinEvent(
  binId: string,
  type: BinActivityEvent['type'],
  points: number,
): void {
  const db = readDb();
  if (!db.bins.some((bin) => bin.id === binId)) {
    throw new Error(`Cannot record kiosk event for unknown bin: ${binId}`);
  }
  db.binEvents[binId] = {
    type,
    timestamp: new Date().toISOString(),
    points: type === 'accepted' ? points : 0,
  };
  writeDb(db);
}

export function getBinEvent(binId: string): BinActivityEvent | undefined {
  return readDb().binEvents[binId];
}

export function recordDropoff(params: {
  userId: string;
  bin: HotspotBin;
  sku: BottleSKU;
  qrToken: string;
  photoHash: string;
  visionAudit: VisionCheckResult;
}): UserSnapshot {
  const db = readDb();
  const user = ensureUser(db, params.userId);
  const nowMs = Date.now();
  const qrKey = buildQrReplayKey(params.bin.id, params.qrToken);

  if (isPhotoHashUsed(db, params.photoHash, user.userId)) {
    throw new PhotoHashAlreadyUsedError();
  }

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
  savePhotoHash(db, params.photoHash, user.userId);
  db.binEvents[params.bin.id] = {
    type: 'accepted',
    timestamp: new Date(nowMs).toISOString(),
    points: params.sku.points,
  };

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
  phoneNumber?: string;
}):
  | { ok: true; receipt: RedemptionRecord; wallet: WalletSummary }
  | { ok: false; error: string; statusCode: number } {
  const targetUserId = (params.userId || DEFAULT_USER_ID).trim() || DEFAULT_USER_ID;
  const reward = getRewardById(params.rewardId);
  if (!reward) {
    return { ok: false, error: 'Selected reward does not exist.', statusCode: 404 };
  }

  const sanitizedPhone =
    reward.type === 'DONATION' ? '' : (params.phoneNumber ?? '').trim();
  if (reward.type !== 'DONATION' && sanitizedPhone.length < 7) {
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
    ...(sanitizedPhone ? { phoneNumber: sanitizedPhone } : {}),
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
  db.usedPhotoHashes = [];
  db.usedPhotoHashesByUser = {};
  db.dropoffSessions = {};
  db.binEvents = {};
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
