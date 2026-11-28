import type { BottleSKU, HotspotBin, RewardItem } from './types';

export const BOTTLE_SKUS: Record<string, BottleSKU> = {
  '5449000297280': {
    barcode: '5449000297280',
    brand: 'Coca-Cola Original 50cl',
    volumeMl: 500,
    material: 'PET_PLASTIC',
    points: 20,
    weightGrams: 24,
  },
  '5449000000996': {
    barcode: '5449000000996',
    brand: 'Coca-Cola 35cl PET',
    volumeMl: 350,
    material: 'PET_PLASTIC',
    points: 15,
    weightGrams: 18,
  },
  '6151100040119': {
    barcode: '6151100040119',
    brand: 'Eva Table Water 75cl',
    volumeMl: 750,
    material: 'PET_PLASTIC',
    points: 25,
    weightGrams: 28,
  },
  '6154000002107': {
    barcode: '6154000002107',
    brand: 'Bigi Cola / Pepsi 60cl',
    volumeMl: 600,
    material: 'PET_PLASTIC',
    points: 20,
    weightGrams: 25,
  },
};

export const FUOYE_BINS: HotspotBin[] = [
  {
    id: 'BIN-FUOYE-01',
    name: 'Faculty of Science Courtyard',
    landmark: 'Outside CSC / Physics Walkway',
    lat: 7.7796,
    lng: 5.3168,
    radiusMeters: 60,
    status: 'ACTIVE',
  },
  {
    id: 'BIN-FUOYE-02',
    name: 'University Main Gate Hub',
    landmark: 'Oye-Afao Road Shuttle Park',
    lat: 7.7752,
    lng: 5.3151,
    radiusMeters: 60,
    status: 'ACTIVE',
  },
  {
    id: 'BIN-FUOYE-03',
    name: 'Student Union / Auditorium Lawn',
    landmark: 'Build54 Event Venue Drop-Off',
    lat: 7.781,
    lng: 5.3182,
    radiusMeters: 80,
    status: 'ACTIVE',
  },
];

export const ANTI_FRAUD_RULES = {
  QR_WINDOW_SECONDS: 15,
  COOLDOWN_SECONDS: 120,
  DAILY_BOTTLE_CAP: 10,
  MIN_VISION_CONFIDENCE: 0.65,
} as const;

export const REWARD_CATALOG: RewardItem[] = [
  {
    id: 'mtn-100-airtime',
    name: 'MTN ₦100 Airtime',
    provider: 'MTN',
    type: 'AIRTIME',
    pointsCost: 100,
    description: 'Instant ₦100 MTN airtime recharge voucher',
  },
  {
    id: 'airtel-100-airtime',
    name: 'Airtel ₦100 Airtime',
    provider: 'AIRTEL',
    type: 'AIRTIME',
    pointsCost: 100,
    description: 'Instant ₦100 Airtel airtime recharge voucher',
  },
  {
    id: 'glo-200mb-data',
    name: 'Glo 200MB Data',
    provider: 'GLO',
    type: 'DATA',
    pointsCost: 120,
    description: 'Instant Glo 200MB campus data bundle',
  },
  {
    id: 'mtn-500mb-data',
    name: 'MTN 500MB Campus Data',
    provider: 'MTN',
    type: 'DATA',
    pointsCost: 200,
    description: 'Instant MTN 500MB campus study data bundle',
  },
];

export function getBinById(binId: string): HotspotBin | undefined {
  return FUOYE_BINS.find((bin) => bin.id === binId);
}

export function getSkuByBarcode(barcode: string): BottleSKU | undefined {
  return BOTTLE_SKUS[barcode.trim()];
}

export function getRewardById(rewardId: string): RewardItem | undefined {
  return REWARD_CATALOG.find((reward) => reward.id === rewardId);
}
