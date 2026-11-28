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

function parseCandidateJsonObject(candidate: string): VisionCheckResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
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

function extractVisionJson(rawText: string): VisionCheckResult | null {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Try direct slice from first '{' to last '}'
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const direct = parseCandidateJsonObject(
      cleaned.slice(firstBrace, lastBrace + 1),
    );
    if (direct) return direct;

    // Scan from the last '{' backwards in case earlier text contained braces
    let cursor = cleaned.lastIndexOf('{', lastBrace);
    while (cursor !== -1) {
      const attempt = parseCandidateJsonObject(
        cleaned.slice(cursor, lastBrace + 1),
      );
      if (attempt) return attempt;
      cursor = cursor > 0 ? cleaned.lastIndexOf('{', cursor - 1) : -1;
    }
  }

  return null;
}

function resolveModelCandidates(): string[] {
  const configured = process.env.GEMMA_MODEL?.trim() || 'gemma-4-26b-a4b-it';
  // gemma-4-27b-it was a preview placeholder; live Google AI Studio Gemma 4 ID is gemma-4-26b-a4b-it,
  // with fast high-availability fallbacks if Gemma 4 experiences temporary 503 demand spikes on stage.
  const normalizedPrimary =
    configured === 'gemma-4-27b-it' ? 'gemma-4-26b-a4b-it' : configured;

  const candidates = [
    normalizedPrimary,
    'gemma-4-26b-a4b-it',
    'gemini-3.8-flash',
    'gemini-3.5-flash-lite',
  ];
  return Array.from(new Set(candidates));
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

  const modelsToTry = resolveModelCandidates();
  let lastError = 'Vision audit service unavailable.';

  for (const model of modelsToTry) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent`;

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        signal: AbortSignal.timeout(18000),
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
            // Gemma 4 emits internal `thought: true` parts that count toward maxOutputTokens
            maxOutputTokens: 1536,
            ...(model.startsWith('gemini-')
              ? { responseMimeType: 'application/json' }
              : {}),
          },
        }),
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        lastError = `Model ${model} returned HTTP ${response.status}${
          errText ? `: ${errText.slice(0, 200)}` : ''
        }`;
        // Retry next fallback model if model is not found (404) or temporarily overloaded (429/503)
        if (
          response.status === 404 ||
          response.status === 429 ||
          response.status === 503
        ) {
          continue;
        }
        return { ok: false, error: lastError };
      }

      const payload = (await response.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string; thought?: boolean }>;
          };
        }>;
      };

      const parts = payload.candidates?.[0]?.content?.parts ?? [];
      // Exclude Gemma 4 internal thinking parts (`thought: true`) so only the JSON answer is parsed
      const answerParts = parts.filter((part) => !part.thought);
      const rawText = (answerParts.length > 0 ? answerParts : parts)
        .map((part) => part.text ?? '')
        .join('\n')
        .trim();

      if (!rawText) {
        lastError = `Model ${model} returned an empty response.`;
        continue;
      }

      const parsed = extractVisionJson(rawText);
      if (!parsed) {
        return {
          ok: false,
          error: `Unable to parse vision audit JSON: ${rawText.slice(0, 160)}`,
        };
      }

      return { ok: true, result: parsed };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unknown network error calling vision API.';
      lastError = `Vision verification request failed (${model}): ${message}`;
    }
  }

  return { ok: false, error: lastError };
}
