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
  '6154000082000': {
    barcode: '6154000082000',
    brand: 'Bigi Cola / Pepsi 60cl',
    volumeMl: 600,
    material: 'PET_PLASTIC',
    points: 20,
    weightGrams: 25,
  },
  '5449000054227': {
    barcode: '5449000054227',
    brand: 'Coca-Cola 50cl PET',
    volumeMl: 500,
    material: 'PET_PLASTIC',
    points: 20,
    weightGrams: 24,
  },
  '5449000011527': {
    barcode: '5449000011527',
    brand: 'Fanta Orange 50cl PET',
    volumeMl: 500,
    material: 'PET_PLASTIC',
    points: 20,
    weightGrams: 24,
  },
  '5449000014535': {
    barcode: '5449000014535',
    brand: 'Sprite Lemon-Lime 50cl PET',
    volumeMl: 500,
    material: 'PET_PLASTIC',
    points: 20,
    weightGrams: 24,
  },
  '6151100040102': {
    barcode: '6151100040102',
    brand: 'Eva Table Water 50cl',
    volumeMl: 500,
    material: 'PET_PLASTIC',
    points: 15,
    weightGrams: 20,
  },
  '6151100040126': {
    barcode: '6151100040126',
    brand: 'Eva Table Water 150cl',
    volumeMl: 1500,
    material: 'PET_PLASTIC',
    points: 30,
    weightGrams: 38,
  },
  '6156000046016': {
    barcode: '6156000046016',
    brand: 'CWay Table Water 75cl',
    volumeMl: 750,
    material: 'PET_PLASTIC',
    points: 25,
    weightGrams: 27,
  },
  '6151100230015': {
    barcode: '6151100230015',
    brand: 'Aquafina Table Water 75cl',
    volumeMl: 750,
    material: 'PET_PLASTIC',
    points: 25,
    weightGrams: 26,
  },
  '6151100230114': {
    barcode: '6151100230114',
    brand: 'Pepsi 50cl PET',
    volumeMl: 500,
    material: 'PET_PLASTIC',
    points: 20,
    weightGrams: 24,
  },
  '6151100230213': {
    barcode: '6151100230213',
    brand: '7Up Lemon-Lime 50cl PET',
    volumeMl: 500,
    material: 'PET_PLASTIC',
    points: 20,
    weightGrams: 24,
  },
  '6154000028411': {
    barcode: '6154000028411',
    brand: 'Fearless Energy Drink 50cl PET',
    volumeMl: 500,
    material: 'PET_PLASTIC',
    points: 20,
    weightGrams: 26,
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
  SESSION_MAX_BOTTLES: 4,
  SESSION_IDLE_TTL_SECONDS: 120,
  SESSION_MAX_LIFETIME_SECONDS: 300,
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
  {
    id: 'campus-cleanup-fund',
    name: 'Campus Cleanup Fund',
    provider: 'COMMUNITY',
    type: 'DONATION',
    pointsCost: 50,
    description: 'Donate points toward FUOYE campus cleanup projects',
  },
  {
    id: 'campus-cleanup-kit',
    name: 'Community Cleanup Kit',
    provider: 'COMMUNITY',
    type: 'DONATION',
    pointsCost: 100,
    description: 'Support shared cleanup supplies for campus volunteers',
  },
];

/**
 * Validates genuine GS1 retail barcodes (EAN-8, UPC-A 12, EAN-13)
 * using the standard GS1 Mod-10 check-digit algorithm.
 * Rejects dummy repeating sequences like "0000000000000".
 */
export function isValidGs1Barcode(code: string): boolean {
  if (!/^(?:\d{8}|\d{12}|\d{13})$/.test(code)) {
    return false;
  }
  if (/^(\d)\1+$/.test(code)) {
    return false;
  }

  const digits = code.split('').map(Number);
  const checkDigit = digits[digits.length - 1];
  let sum = 0;

  for (let i = digits.length - 2, posFromRight = 1; i >= 0; i--, posFromRight++) {
    const weight = posFromRight % 2 === 1 ? 3 : 1;
    sum += digits[i] * weight;
  }

  const expectedCheck = (10 - (sum % 10)) % 10;
  return checkDigit === expectedCheck;
}

export function getBinById(binId: string): HotspotBin | undefined {
  return FUOYE_BINS.find((bin) => bin.id === binId);
}

export function getSkuByBarcode(barcode: string): BottleSKU | undefined {
  const cleaned = barcode.trim();
  if (!cleaned) {
    return undefined;
  }

  const catalogMatch = BOTTLE_SKUS[cleaned];
  if (catalogMatch) {
    return catalogMatch;
  }

  // Accept any genuine GS1 check-digit-verified retail bottle barcode scanned in the wild;
  // Gemma 4 Vision still audits that the physical item is an empty/crushed PET bottle in a bin.
  if (isValidGs1Barcode(cleaned)) {
    return {
      barcode: cleaned,
      brand: 'Verified Retail PET Bottle',
      volumeMl: 500,
      material: 'PET_PLASTIC',
      points: 20,
      weightGrams: 24,
    };
  }

  return undefined;
}

export function getRewardById(rewardId: string): RewardItem | undefined {
  return REWARD_CATALOG.find((reward) => reward.id === rewardId);
}
