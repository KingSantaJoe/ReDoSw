import { NextResponse } from 'next/server';
import { BOTTLE_SKUS, getSkuByBarcode, isValidGs1Barcode } from '@/lib/catalog';
import type { BottleSKU } from '@/lib/types';

interface OpenFoodFactsProduct {
  product_name?: string;
  brands?: string;
  quantity?: string;
}

interface OpenFoodFactsResponse {
  status?: number;
  product?: OpenFoodFactsProduct;
}

function jsonResponse(
  body: Record<string, unknown>,
  status = 200,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

function parseVolumeMl(quantity?: string): number {
  const match = quantity?.match(/(\d+(?:[.,]\d+)?)\s*(ml|cl|l)\b/i);
  if (!match) return 500;

  const amount = Number(match[1].replace(',', '.'));
  const unit = match[2].toLowerCase();
  const volumeMl = amount * (unit === 'l' ? 1000 : unit === 'cl' ? 10 : 1);
  return Number.isFinite(volumeMl) && volumeMl > 0 && volumeMl <= 10000
    ? Math.round(volumeMl)
    : 500;
}

function createOpenFoodFactsSku(
  barcode: string,
  product: OpenFoodFactsProduct,
): BottleSKU {
  const volumeMl = parseVolumeMl(product.quantity);
  const productName = product.product_name?.trim();
  const brands = product.brands?.trim();
  const brand =
    productName && brands && !productName.toLowerCase().includes(brands.toLowerCase())
      ? `${brands} ${productName}`
      : productName || brands || 'Verified Retail PET Bottle';

  return {
    barcode,
    brand: brand.slice(0, 120),
    volumeMl,
    weightGrams: Math.round(15 + volumeMl * 0.017),
    points: volumeMl <= 350 ? 15 : volumeMl <= 600 ? 20 : volumeMl <= 1000 ? 25 : 30,
    material: 'PET_PLASTIC',
  };
}

function getFallbackResponse(barcode: string): NextResponse {
  const sku = getSkuByBarcode(barcode);
  if (!sku) {
    return jsonResponse({ error: 'INVALID_SKU' }, 400);
  }
  return jsonResponse({ sku, source: 'gs1-fallback' });
}

export async function GET(request: Request) {
  const barcode = new URL(request.url).searchParams.get('barcode')?.trim() || '';
  const catalogSku = BOTTLE_SKUS[barcode];
  if (catalogSku) {
    return jsonResponse({ sku: catalogSku, source: 'catalog' });
  }

  if (!isValidGs1Barcode(barcode)) {
    return jsonResponse({ error: 'INVALID_SKU' }, 400);
  }

  try {
    const response = await fetch(
      `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(barcode)}.json?fields=product_name,brands,quantity`,
      { signal: AbortSignal.timeout(1800) },
    );
    if (response.ok) {
      const data = (await response.json()) as OpenFoodFactsResponse;
      const product = data.status === 1 ? data.product : undefined;
      if (product) {
        return jsonResponse({
          sku: createOpenFoodFactsSku(barcode, product),
          source: 'openfoodfacts',
        });
      }
    }
  } catch {
    // Network failures and the short lookup timeout both use the local GS1 fallback.
  }

  return getFallbackResponse(barcode);
}
