import type { VisionCheckResult } from './types';

type GemmaVerifyResponse =
  | { ok: true; result: VisionCheckResult }
  | { ok: false; error: string };

function normalizeBase64Image(
  rawImageBase64: string,
  fallbackMimeType?: string,
): { data: string; mimeType: string } | null {
  const trimmed = typeof rawImageBase64 === 'string' ? rawImageBase64.trim() : '';
  if (!trimmed) {
    return null;
  }

  const dataUrlMatch = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/i.exec(
    trimmed,
  );
  if (dataUrlMatch) {
    const extractedMime = dataUrlMatch[1].toLowerCase();
    const cleanedData = dataUrlMatch[2].replace(/\s+/g, '');
    return cleanedData ? { data: cleanedData, mimeType: extractedMime } : null;
  }

  const cleanedData = trimmed.replace(/\s+/g, '');
  const mime =
    fallbackMimeType && fallbackMimeType.trim().startsWith('image/')
      ? fallbackMimeType.trim()
      : 'image/jpeg';

  return cleanedData ? { data: cleanedData, mimeType: mime } : null;
}

function extractVisionJson(rawText: string): VisionCheckResult | null {
  let cleaned = rawText.trim();

  // Strip markdown code fences if the model wraps JSON in ```json ... ```
  cleaned = cleaned
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  const jsonSlice = cleaned.slice(firstBrace, lastBrace + 1);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonSlice);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') {
    return null;
  }

  const obj = parsed as Record<string, unknown>;
  if (
    typeof obj.is_pet_bottle !== 'boolean' ||
    typeof obj.is_empty_or_crushed !== 'boolean' ||
    typeof obj.in_bin_context !== 'boolean' ||
    typeof obj.confidence !== 'number' ||
    !Number.isFinite(obj.confidence) ||
    typeof obj.reason !== 'string'
  ) {
    return null;
  }

  return {
    is_pet_bottle: obj.is_pet_bottle,
    is_empty_or_crushed: obj.is_empty_or_crushed,
    in_bin_context: obj.in_bin_context,
    confidence: Math.min(1, Math.max(0, obj.confidence)),
    reason: obj.reason.trim() || 'Vision audit completed.',
  };
}

export async function verifyDropoffImage(
  imageBase64: string,
  mimeType: string,
  expectedBottleBrand?: string,
): Promise<GemmaVerifyResponse> {
  const apiKey = process.env.GEMMA_API_KEY?.trim();
  if (!apiKey || apiKey === 'your_google_ai_studio_key_here') {
    return {
      ok: false,
      error:
        'GEMMA_API_KEY is not configured. Add a valid Google AI Studio API key in .env.local.',
    };
  }

  const normalizedImage = normalizeBase64Image(imageBase64, mimeType);
  if (!normalizedImage) {
    return {
      ok: false,
      error: 'A valid base64 drop-off photo is required for vision verification.',
    };
  }

  const model = process.env.GEMMA_MODEL?.trim() || 'gemma-4-27b-it';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model,
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const expectedContext = expectedBottleBrand
    ? `Expected bottle scanned by barcode: "${expectedBottleBrand}".`
    : 'Expected bottle: PET plastic beverage or water bottle.';

  const prompt = [
    'You are the strict ReDoSw recycling drop-off visual auditor.',
    expectedContext,
    'Inspect this photo and verify ALL THREE physical requirements:',
    '1. is_pet_bottle: True ONLY if a clear or colored PET plastic bottle is clearly visible (reject empty hands, random objects, aluminum cans, or blurry/unidentifiable scenes).',
    '2. is_empty_or_crushed: True ONLY if the bottle appears empty, mostly drained, or crushed/squeezed for recycling (reject full, unopened, or sealed liquid-filled bottles).',
    '3. in_bin_context: True ONLY if the bottle is being dropped into, held directly above/at the opening of, or sitting inside a recycling bin, waste bin, or drop-off container (reject bottles sitting on desks, tables, shelves, beds, or held casually in mid-air with no bin/container visible).',
    '',
    'Respond with ONLY raw JSON matching this exact schema and no markdown or extra prose:',
    '{"is_pet_bottle": boolean, "is_empty_or_crushed": boolean, "in_bin_context": boolean, "confidence": number, "reason": string}',
    'confidence must be a decimal between 0.0 and 1.0.',
  ].join('\n');

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(25000),
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: normalizedImage.mimeType,
                  data: normalizedImage.data,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: 300,
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      return {
        ok: false,
        error: `Gemma API returned HTTP ${response.status}${
          errText ? `: ${errText.slice(0, 200)}` : ''
        }`,
      };
    }

    const payload = (await response.json()) as {
      candidates?: Array<{
        content?: {
          parts?: Array<{ text?: string }>;
        };
      }>;
    };

    const rawText =
      payload.candidates?.[0]?.content?.parts
        ?.map((part) => part.text ?? '')
        .join('\n')
        .trim() ?? '';

    if (!rawText) {
      return {
        ok: false,
        error: 'Gemma API returned an empty response.',
      };
    }

    const parsed = extractVisionJson(rawText);
    if (!parsed) {
      return {
        ok: false,
        error: `Unable to parse Gemma audit JSON from response: ${rawText.slice(0, 160)}`,
      };
    }

    return { ok: true, result: parsed };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Unknown network error calling Gemma API.';
    return {
      ok: false,
      error: `Vision verification request failed: ${message}`,
    };
  }
}
