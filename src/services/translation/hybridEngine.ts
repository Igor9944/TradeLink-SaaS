// ============================================================================
// TRADELINK V6.2 — HYBRID TRANSLATION ENGINE
// Orchestrates Google Cloud Translation + Gemini with Redis cache,
// security pipeline reuse, glossary post-processing, and Prisma persistence.
// CentralTranslationService.translateTextSync() is kept as final fallback.
// ============================================================================

import { CentralTranslationService, TranslationRequestOptions, TranslationResponseResult, setHybridMetricsProvider } from '../translationEngine';
import { TradeGlossaryManager } from '../tradeGlossary';
import { geminiAiService } from '../geminiAiService';
import { generateSha256Hash } from '../securityCrypto';
import { googleCloudTranslationProvider } from './googleCloudProvider';
import { translationRouter } from './translationRouter';
import { redisTranslationCache } from './redisTranslationCache';
import { translationMetricsService } from './translationMetrics';

const HYBRID_ENGINE_VERSION = 'tradelink-hybrid-v6.2';

export class HybridTranslationEngine {
  private static instance: HybridTranslationEngine | null = null;

  private constructor() {}

  public static getInstance(): HybridTranslationEngine {
    if (!HybridTranslationEngine.instance) {
      HybridTranslationEngine.instance = new HybridTranslationEngine();
      // Register metrics provider with the base engine (avoids circular static import)
      setHybridMetricsProvider(() => translationMetricsService.getStats() as unknown as Record<string, unknown>);
    }
    return HybridTranslationEngine.instance;
  }

  public async translate(
    options: TranslationRequestOptions
  ): Promise<TranslationResponseResult> {
    const startTime = performance.now();
    const textToTranslate = options.text.trim();

    if (!textToTranslate) {
      return this.buildEmptyResult(options);
    }

    // Detect source language if not provided
    const detection = CentralTranslationService.detectLanguage(textToTranslate);
    const detectedLang = detection.detectedLang === 'unknown' ? 'fr' : detection.detectedLang;
    const sourceLang = (options.sourceLang ?? detectedLang) as 'fr' | 'en' | 'ar';
    const targetLang = options.targetLang as 'fr' | 'en' | 'ar';

    if ((sourceLang as string) === (targetLang as string)) {
      return this.buildPassthroughResult(textToTranslate, sourceLang, targetLang, startTime);
    }

    // Build deterministic cache key (same algorithm as CentralTranslationService)
    const cacheKey = generateSha256Hash(`${sourceLang}:${targetLang}:${textToTranslate}`);

    // L1: Check Redis cache
    if (!options.bypassCache) {
      const cached = await redisTranslationCache.get(cacheKey);
      if (cached) {
        const durationMs = performance.now() - startTime;
        translationMetricsService.record({
          providerName: cached.providerName as 'GOOGLE_CLOUD_TRANSLATE' | 'GOOGLE_GEMINI_NEURAL' | 'TRADELINK_NEURAL_GLOSSARY',
          textLength: textToTranslate.length,
          latencyMs: durationMs,
          cached: true,
        });
        return {
          originalText: textToTranslate,
          sourceLang: sourceLang as typeof options.sourceLang,
          translatedText: cached.translatedText,
          targetLang: targetLang as typeof options.targetLang,
          confidenceScore: 0.99,
          engineVersion: HYBRID_ENGINE_VERSION,
          cached: true,
          durationMs,
          glossaryApplied: false,
          isInformativeOnly: options.entityType === 'DOCUMENT',
          provenance: cached.providerName as TranslationResponseResult['provenance'],
          redactedTermsCount: 0,
          translationHash: cacheKey,
          translatedAt: new Date().toISOString(),
        };
      }
    }

    // Apply security pipeline — redact PII and protect technical tokens
    // before sending to any external provider
    const { sanitizedText, redactionMap } = CentralTranslationService.redactSensitiveData(textToTranslate);
    const { protectedText, placeholdersMap } = CentralTranslationService.preserveTechnicalTokens(
      sanitizedText,
      options.preserveTerms
    );

    // Select provider
    const provider = translationRouter.selectProvider(textToTranslate);
    let rawTranslated: string | null = null;
    let providerName: 'GOOGLE_CLOUD_TRANSLATE' | 'GOOGLE_GEMINI_NEURAL' | 'TRADELINK_NEURAL_GLOSSARY' =
      'TRADELINK_NEURAL_GLOSSARY';

    // Attempt Google Cloud Translation (primary for short texts)
    if (provider === 'google_cloud' && googleCloudTranslationProvider.isConfigured()) {
      try {
        const gcResult = await googleCloudTranslationProvider.translate(
          protectedText,
          sourceLang,
          targetLang
        );
        rawTranslated = gcResult.translatedText;
        providerName = 'GOOGLE_CLOUD_TRANSLATE';
      } catch (err) {
        console.warn(
          '[HybridTranslationEngine] Google Cloud failed, trying Gemini fallback:',
          (err as Error).message
        );
        translationMetricsService.record({
          providerName: 'GOOGLE_CLOUD_TRANSLATE',
          textLength: textToTranslate.length,
          latencyMs: 0,
          cached: false,
          error: true,
        });
      }
    }

    // Attempt Gemini (primary for long texts, or fallback when GC failed)
    if (rawTranslated === null && geminiAiService.isConfigured()) {
      try {
        const prompt =
          `Translate the following B2B text from ${sourceLang.toUpperCase()} to ${targetLang.toUpperCase()}. ` +
          `Return ONLY the translated text, nothing else.\n\n${protectedText}`;
        const geminiRes = await geminiAiService.generateContent(prompt, {
          model: 'gemini-1.5-flash',
          temperature: 0.1,
          systemInstruction:
            'You are a professional B2B multilingual translator for TradeLink. ' +
            'Preserve __TL_TOKEN_x__ and __TL_REDACTED_x__ placeholders exactly. ' +
            'Return only the translated text.',
        });
        if (geminiRes.text && geminiRes.text.trim()) {
          rawTranslated = geminiRes.text.trim();
          providerName = 'GOOGLE_GEMINI_NEURAL';
        }
      } catch (err) {
        console.warn(
          '[HybridTranslationEngine] Gemini failed, using regex fallback:',
          (err as Error).message
        );
        translationMetricsService.record({
          providerName: 'GOOGLE_GEMINI_NEURAL',
          textLength: textToTranslate.length,
          latencyMs: 0,
          cached: false,
          error: true,
        });
      }
    }

    // Final fallback: regex engine from translateTextSync (always available, no network)
    if (rawTranslated === null) {
      const syncResult = CentralTranslationService.translateTextSync({
        ...options,
        bypassCache: true,
      });
      rawTranslated = syncResult.translatedText;
      providerName = 'TRADELINK_NEURAL_GLOSSARY';
    }

    // Restore technical tokens and redacted data
    let restored = rawTranslated;
    for (const [placeholder, token] of placeholdersMap.entries()) {
      restored = restored.split(placeholder).join(token);
    }
    for (const [placeholder, original] of redactionMap.entries()) {
      restored = restored.split(placeholder).join(original);
    }

    // Apply glossary post-processing
    const { transformedText: withGlossary, termsAppliedCount } =
      TradeGlossaryManager.applyGlossaryToText(restored, sourceLang, targetLang);

    const finalTranslated = withGlossary;
    const durationMs = performance.now() - startTime;

    // Store in Redis cache (non-blocking — fire and forget)
    if (!options.bypassCache) {
      redisTranslationCache
        .set(cacheKey, {
          translatedText: finalTranslated,
          providerName,
          sourceLang,
          targetLang,
          cachedAt: Date.now(),
        })
        .catch(() => {});
    }

    // Record metrics
    translationMetricsService.record({
      providerName,
      textLength: textToTranslate.length,
      latencyMs: durationMs,
      cached: false,
    });

    // Persist to Prisma asynchronously (non-blocking)
    if (options.entityType && options.entityId && options.field) {
      this.persistTranslationAsync({
        entityType: options.entityType,
        entityId: options.entityId,
        field: options.field,
        sourceLang,
        targetLang,
        originalText: textToTranslate,
        translatedText: finalTranslated,
        providerName,
        engineVersion: HYBRID_ENGINE_VERSION,
        confidenceScore:
          providerName === 'GOOGLE_CLOUD_TRANSLATE'
            ? 0.98
            : providerName === 'GOOGLE_GEMINI_NEURAL'
            ? 0.99
            : 0.85,
        glossaryApplied: termsAppliedCount > 0,
        contentHashSha256: cacheKey,
      });
    }

    return {
      originalText: textToTranslate,
      sourceLang: sourceLang as typeof options.sourceLang,
      translatedText: finalTranslated,
      targetLang: targetLang as typeof options.targetLang,
      confidenceScore:
        providerName === 'GOOGLE_CLOUD_TRANSLATE'
          ? 0.98
          : providerName === 'GOOGLE_GEMINI_NEURAL'
          ? 0.99
          : 0.85,
      engineVersion: HYBRID_ENGINE_VERSION,
      cached: false,
      durationMs,
      glossaryApplied: termsAppliedCount > 0,
      isInformativeOnly: options.entityType === 'DOCUMENT',
      provenance: providerName as TranslationResponseResult['provenance'],
      redactedTermsCount: redactionMap.size,
      translationHash: cacheKey,
      translatedAt: new Date().toISOString(),
      legalDisclaimer:
        options.entityType === 'DOCUMENT'
          ? 'Traduction automatique non certifiée — Seul le document source original fait foi.'
          : undefined,
    };
  }

  private persistTranslationAsync(record: {
    entityType: string;
    entityId: string;
    field: string;
    sourceLang: string;
    targetLang: string;
    originalText: string;
    translatedText: string;
    providerName: string;
    engineVersion: string;
    confidenceScore: number;
    glossaryApplied: boolean;
    contentHashSha256: string;
  }): void {
    setImmediate(async () => {
      try {
        const { translationRepository } = await import('./translationRepository');
        await translationRepository.upsertTranslation(record);
      } catch {
        // Non-critical — translation was already returned to the caller
      }
    });
  }

  private buildEmptyResult(options: TranslationRequestOptions): TranslationResponseResult {
    return {
      originalText: '',
      sourceLang: options.sourceLang ?? 'fr',
      translatedText: '',
      targetLang: options.targetLang,
      confidenceScore: 1.0,
      engineVersion: HYBRID_ENGINE_VERSION,
      cached: false,
      durationMs: 0,
      glossaryApplied: false,
      isInformativeOnly: false,
      redactedTermsCount: 0,
      translationHash: '',
    };
  }

  private buildPassthroughResult(
    text: string,
    sourceLang: string,
    targetLang: string,
    startTime: number
  ): TranslationResponseResult {
    return {
      originalText: text,
      sourceLang: sourceLang as TranslationRequestOptions['sourceLang'],
      translatedText: text,
      targetLang: targetLang as TranslationRequestOptions['targetLang'],
      confidenceScore: 1.0,
      engineVersion: HYBRID_ENGINE_VERSION,
      cached: false,
      durationMs: performance.now() - startTime,
      glossaryApplied: false,
      isInformativeOnly: false,
      redactedTermsCount: 0,
      translationHash: generateSha256Hash(`${sourceLang}:${targetLang}:${text}`),
    };
  }
}

export const hybridTranslationEngine = HybridTranslationEngine.getInstance();
