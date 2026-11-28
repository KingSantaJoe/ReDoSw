export interface HotspotBin {
  id: string;
  name: string;
  landmark: string;
  lat: number;
  lng: number;
  radiusMeters: number;
  status: 'ACTIVE' | 'FULL';
}

export interface BottleSKU {
  barcode: string;
  brand: string;
  volumeMl: number;
  material: 'PET_PLASTIC' | 'ALUMINUM_CAN';
  points: number;
  weightGrams: number;
}

export interface RewardItem {
  id: string;
  name: string;
  provider: 'MTN' | 'AIRTEL' | 'GLO' | 'COMMUNITY';
  type: 'AIRTIME' | 'DATA' | 'DONATION';
  pointsCost: number;
  description: string;
}

export interface BinTokenPayload {
  binId: string;
  token: string;
  window: number;
  expiresInSeconds: number;
  windowDurationSeconds: number;
}

export interface VerifyDropoffRequest {
  userId?: string;
  barcode: string;
  binId?: string;
  qrToken?: string;
  sessionId?: string;
  userLat?: number;
  userLng?: number;
  demoBypassGps?: boolean;
  imageBase64: string;
  mimeType: string;
}

export interface VisionCheckResult {
  is_pet_bottle: boolean;
  is_empty_or_crushed: boolean;
  in_bin_context: boolean;
  confidence: number;
  reason: string;
}

export type DropoffErrorCode =
  | 'INVALID_SKU'
  | 'QR_EXPIRED'
  | 'QR_REPLAYED'
  | 'OUT_OF_GEOFENCE'
  | 'COOLDOWN_ACTIVE'
  | 'DAILY_CAP_REACHED'
  | 'DUPLICATE_PHOTO'
  | 'SESSION_ACTIVE'
  | 'SESSION_EXPIRED'
  | 'SESSION_LIMIT_REACHED'
  | 'VISION_REJECTED'
  | 'VISION_ERROR';

export interface VerifyDropoffResponse {
  approved: boolean;
  errorCode?: DropoffErrorCode;
  message: string;
  pointsAwarded: number;
  newBalance: number;
  cooldownSecondsRemaining?: number;
  dailyCountUsed?: number;
  dailyCap?: number;
  visionAudit?: VisionCheckResult;
  sessionProgress?: {
    bottlesAccepted: number;
    bottlesRemaining: number;
    pointsEarned: number;
    gramsEarned: number;
  };
}

export interface DropoffSession {
  sessionId: string;
  userId: string;
  binId: string;
  createdAt: number;
  expiresAt: number;
  hardExpiresAt: number;
  bottlesAccepted: number;
  maxBottles: number;
  pointsEarned: number;
  gramsEarned: number;
  status: 'active' | 'ended' | 'expired';
}

export interface DropoffSessionSummary {
  bottles: number;
  points: number;
  grams: number;
}

export interface BinActivityEvent {
  type: 'accepted' | 'rejected';
  timestamp: string;
  points: number;
}

export interface DropoffRecord {
  id: string;
  userId: string;
  binId: string;
  binName: string;
  barcode: string;
  brand: string;
  pointsAwarded: number;
  weightGrams: number;
  timestamp: string;
  sessionId?: string;
  visionAudit?: VisionCheckResult;
}

export interface RedemptionRecord {
  id: string;
  userId: string;
  rewardId: string;
  rewardName: string;
  pointsCost: number;
  phoneNumber?: string;
  voucherCode: string;
  timestamp: string;
}

export interface WalletSummary {
  userId: string;
  points: number;
  totalGramsDiverted: number;
  dailyCountUsed: number;
  dailyCap: number;
  cooldownSecondsRemaining: number;
  dropoffs: DropoffRecord[];
  redemptions: RedemptionRecord[];
  rewardCatalog: RewardItem[];
}

export interface RedeemRewardRequest {
  userId?: string;
  rewardId: string;
  phoneNumber?: string;
}

export interface RedeemRewardResponse {
  success: boolean;
  message: string;
  receipt?: RedemptionRecord;
  wallet?: WalletSummary;
}
