// ============================================================================
// TRADELINK V6.2 — GOOGLE CLOUD TRANSLATION & HYBRID ENGINE TEST SUITE
// All tests are self-contained — no real API key required.
// ============================================================================

import { GoogleCloudTranslationProvider, GoogleCloudTranslationError } from '../../services/translation/googleCloudProvider';
import { TranslationRouter } from '../../services/translation/translationRouter';
import { RedisTranslationCache } from '../../services/translation/redisTranslationCache';
import { TranslationMetricsService } from '../../services/translation/translationMetrics';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`[FAIL] ${message}`);
}

function resetSingleton<T extends { new(...args: any[]): object }>(cls: T): void {
  (cls as unknown as Record<string, unknown>)['instance'] = null;
}

export async function runGoogleCloudTranslationTestSuite(): Promise<void> {
  console.log('\n================================================================');
  console.log('🌐 TRADELINK V6.2 — GOOGLE CLOUD TRANSLATION TEST SUITE');
  console.log('================================================================\n');

  // ── [GCT-01] Provider not configured without API key ────────────────────
  console.log('🔹 [GCT-01] Provider configuration check...');
  {
    const originalKey = process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    delete process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    resetSingleton(GoogleCloudTranslationProvider);

    assert(
      GoogleCloudTranslationProvider.getInstance().isConfigured() === false,
      'Provider should not be configured without API key'
    );

    process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY = 'TEST_KEY_GCT01';
    resetSingleton(GoogleCloudTranslationProvider);
    assert(
      GoogleCloudTranslationProvider.getInstance().isConfigured() === true,
      'Provider should be configured with API key present'
    );

    if (originalKey) {
      process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY = originalKey;
    } else {
      delete process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    }
    resetSingleton(GoogleCloudTranslationProvider);
    console.log('  ✅ [GCT-01] Configuration check passed.');
  }

  // ── [GCT-02] Same source and target language (passthrough) ──────────────
  console.log('🔹 [GCT-02] Same source/target language passthrough...');
  {
    process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY = 'TEST_KEY_GCT02';
    resetSingleton(GoogleCloudTranslationProvider);
    const provider = GoogleCloudTranslationProvider.getInstance();
    const result = await provider.translate('Bonjour', 'fr', 'fr');
    assert(result.translatedText === 'Bonjour', 'Same language should return original text unchanged');
    console.log('  ✅ [GCT-02] Same language passthrough passed.');
    delete process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    resetSingleton(GoogleCloudTranslationProvider);
  }

  // ── [GCT-03] Empty text passthrough ─────────────────────────────────────
  console.log('🔹 [GCT-03] Empty text passthrough...');
  {
    process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY = 'TEST_KEY_GCT03';
    resetSingleton(GoogleCloudTranslationProvider);
    const provider = GoogleCloudTranslationProvider.getInstance();
    const result = await provider.translate('', 'fr', 'en');
    assert(result.translatedText === '', 'Empty text should return empty result');
    console.log('  ✅ [GCT-03] Empty text passthrough passed.');
    delete process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    resetSingleton(GoogleCloudTranslationProvider);
  }

  // ── [GCT-04] Text exceeds maximum length ────────────────────────────────
  console.log('🔹 [GCT-04] Text exceeds maximum length...');
  {
    process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY = 'TEST_KEY_GCT04';
    process.env.TRANSLATION_MAX_TEXT_LENGTH = '10';
    resetSingleton(GoogleCloudTranslationProvider);
    const provider = GoogleCloudTranslationProvider.getInstance();
    let threw = false;
    try {
      await provider.translate('This text is definitely over ten characters long', 'fr', 'en');
    } catch (err) {
      threw = true;
      assert(err instanceof GoogleCloudTranslationError, 'Should throw GoogleCloudTranslationError');
      assert(
        (err as GoogleCloudTranslationError).code === 'GOOGLE_CLOUD_TRANSLATE_TEXT_TOO_LONG',
        'Should have TEXT_TOO_LONG code'
      );
      assert((err as GoogleCloudTranslationError).statusCode === 400, 'Should have status 400');
    }
    assert(threw, 'Should have thrown for text exceeding max length');
    delete process.env.TRANSLATION_MAX_TEXT_LENGTH;
    delete process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    resetSingleton(GoogleCloudTranslationProvider);
    console.log('  ✅ [GCT-04] Text length validation passed.');
  }

  // ── [GCT-05] Router — short text → google_cloud ─────────────────────────
  console.log('🔹 [GCT-05] Router selects google_cloud for short text...');
  {
    process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY = 'TEST_GC_KEY';
    process.env.GEMINI_API_KEY = 'TEST_GEMINI_KEY';
    process.env.TRANSLATION_ENABLE_GEMINI = 'true';
    process.env.TRANSLATION_GEMINI_THRESHOLD_CHARS = '150';
    resetSingleton(TranslationRouter);
    const router = TranslationRouter.getInstance();
    const result = router.selectProvider('Bonjour'); // 7 chars — well below 150
    assert(result === 'google_cloud', `Short text should use google_cloud, got: ${result}`);
    delete process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    resetSingleton(TranslationRouter);
    console.log('  ✅ [GCT-05] Router selects google_cloud for short text.');
  }

  // ── [GCT-06] Router — long text → gemini ────────────────────────────────
  console.log('🔹 [GCT-06] Router selects gemini for long text...');
  {
    process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY = 'TEST_GC_KEY';
    process.env.GEMINI_API_KEY = 'TEST_GEMINI_KEY';
    process.env.TRANSLATION_GEMINI_THRESHOLD_CHARS = '150';
    resetSingleton(TranslationRouter);
    const router = TranslationRouter.getInstance();
    const longText = 'A'.repeat(200); // 200 chars — above threshold
    const result = router.selectProvider(longText);
    assert(result === 'gemini', `Long text should use gemini, got: ${result}`);
    delete process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    resetSingleton(TranslationRouter);
    console.log('  ✅ [GCT-06] Router selects gemini for long text.');
  }

  // ── [GCT-07] Router — no providers → fallback ───────────────────────────
  console.log('🔹 [GCT-07] Router falls back when no providers configured...');
  {
    const savedGC = process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    const savedGemini = process.env.GEMINI_API_KEY;
    const savedAI = process.env.GOOGLE_AI_API_KEY;
    const savedGoogle = process.env.GOOGLE_API_KEY;
    delete process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_AI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    resetSingleton(TranslationRouter);
    const router = TranslationRouter.getInstance();
    const result = router.selectProvider('any text');
    assert(result === 'fallback', `Should fall back when no providers available, got: ${result}`);
    if (savedGC) process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY = savedGC;
    if (savedGemini) process.env.GEMINI_API_KEY = savedGemini;
    if (savedAI) process.env.GOOGLE_AI_API_KEY = savedAI;
    if (savedGoogle) process.env.GOOGLE_API_KEY = savedGoogle;
    resetSingleton(TranslationRouter);
    console.log('  ✅ [GCT-07] Fallback when no providers configured.');
  }

  // ── [GCT-08] Metrics accumulation ───────────────────────────────────────
  console.log('🔹 [GCT-08] TranslationMetricsService accumulates counters...');
  {
    const metrics = new TranslationMetricsService();
    metrics.record({ providerName: 'GOOGLE_CLOUD_TRANSLATE', textLength: 100, latencyMs: 120, cached: false });
    metrics.record({ providerName: 'GOOGLE_CLOUD_TRANSLATE', textLength: 50, latencyMs: 80, cached: false });
    metrics.record({ providerName: 'GOOGLE_GEMINI_NEURAL', textLength: 300, latencyMs: 450, cached: false });
    metrics.record({ providerName: 'GOOGLE_CLOUD_TRANSLATE', textLength: 0, latencyMs: 0, cached: true });

    const stats = metrics.getStats();
    assert(stats.totalRequests === 4, `totalRequests should be 4, got ${stats.totalRequests}`);
    assert(stats.googleCloudRequests === 2, `googleCloudRequests should be 2, got ${stats.googleCloudRequests}`);
    assert(stats.geminiRequests === 1, `geminiRequests should be 1, got ${stats.geminiRequests}`);
    assert(stats.cacheHits === 1, `cacheHits should be 1, got ${stats.cacheHits}`);
    assert(stats.cacheHitRatePct === 25, `cacheHitRatePct should be 25, got ${stats.cacheHitRatePct}`);
    assert(stats.googleCloudCharacters === 150, `googleCloudCharacters should be 150, got ${stats.googleCloudCharacters}`);
    assert(stats.estimatedCostUsd > 0, 'estimatedCostUsd should be > 0');
    assert(stats.engineVersion === 'tradelink-hybrid-v6.2', 'engineVersion mismatch');
    console.log('  ✅ [GCT-08] Metrics accumulation correct.');
  }

  // ── [GCT-09] Redis cache in-process fallback ────────────────────────────
  console.log('🔹 [GCT-09] RedisTranslationCache in-process fallback...');
  {
    resetSingleton(RedisTranslationCache);
    const cache = RedisTranslationCache.getInstance();
    cache.clearForTests();

    const key = 'test-key-gct09';
    const data = {
      translatedText: 'Hello',
      providerName: 'GOOGLE_CLOUD_TRANSLATE',
      sourceLang: 'fr',
      targetLang: 'en',
      cachedAt: Date.now(),
    };

    await cache.set(key, data, 60);
    const retrieved = await cache.get(key);
    assert(retrieved !== null, 'Cache should return stored value');
    assert(retrieved!.translatedText === 'Hello', `Cache value mismatch: ${retrieved?.translatedText}`);

    const stats = cache.getStats();
    assert(stats.hits === 1, `Cache hits should be 1, got ${stats.hits}`);

    await cache.invalidate(key);
    const afterInvalidate = await cache.get(key);
    assert(afterInvalidate === null, 'Cache should return null after invalidation');

    cache.clearForTests();
    console.log('  ✅ [GCT-09] Redis cache in-process fallback passed.');
  }

  // ── [GCT-10] TranslationRepository fails silently without Prisma ─────────
  console.log('🔹 [GCT-10] TranslationRepository fails silently without Prisma...');
  {
    const { TranslationRepository: TR } = await import('../../services/translation/translationRepository');
    (TR as unknown as Record<string, unknown>)['instance'] = null;
    const repo = TR.getInstance();

    // Should not throw even if Prisma is unavailable
    await repo.upsertTranslation({
      entityType: 'PRODUCT',
      entityId: 'test-prod-gct10',
      field: 'name',
      sourceLang: 'fr',
      targetLang: 'en',
      originalText: 'Test produit',
      translatedText: 'Test product',
      contentHashSha256: 'abc123def456',
    });

    const result = await repo.findTranslation('PRODUCT', 'test-prod-gct10', 'name', 'en');
    // null = Prisma unavailable, which is acceptable
    assert(
      result === null || typeof result.translatedText === 'string',
      'Should return null or valid record'
    );
    console.log('  ✅ [GCT-10] TranslationRepository fails silently without Prisma.');
  }

  console.log('\n================================================================');
  console.log('🎉 ALL GOOGLE CLOUD TRANSLATION TESTS PASSED (10/10)!');
  console.log('================================================================\n');
}

// Auto-run when executed directly (compatible CJS bundle via run-test.cjs)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const _require = typeof require !== 'undefined' ? require : null;
if (_require && _require.main === _require.cache?.[__filename ?? '']) {
  runGoogleCloudTranslationTestSuite()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('❌ Test suite failed:', err);
      process.exit(1);
    });
} else if (!_require) {
  // ESM context — check via import.meta
  const isMain = typeof __filename === 'undefined'
    ? false
    : process.argv[1]?.includes('google-cloud-translation');
  if (isMain) {
    runGoogleCloudTranslationTestSuite()
      .then(() => process.exit(0))
      .catch((err) => {
        console.error('❌ Test suite failed:', err);
        process.exit(1);
      });
  }
}
