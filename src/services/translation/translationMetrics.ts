// ============================================================================
// TRADELINK V6.2 — TRANSLATION METRICS SERVICE
// Real counters for the hybrid engine — feeds /api/v1/translation/metrics
// Browser-safe : aucun import statique de modules serveur (Redis, Prisma).
// ============================================================================

export interface TranslationMetricsSnapshot {
  totalRequests: number;
  googleCloudRequests: number;
  geminiRequests: number;
  fallbackRequests: number;
  cacheHits: number;
  cacheMisses: number;
  cacheHitRatePct: number;
  googleCloudCharacters: number;
  geminiCharacters: number;
  totalCharacters: number;
  avgLatencyMs: number;
  errorsByProvider: Record<string, number>;
  estimatedCostUsd: number;
  supportedLanguages: string[];
  engineVersion: string;
  quotaRemainingCharacters: number;
}

// Cost estimates (USD per million units)
const GOOGLE_CLOUD_COST_PER_M_CHARS = 20;    // $20/M chars (Basic model)
const GEMINI_FLASH_COST_PER_M_TOKENS = 0.075; // $0.075/M tokens (Gemini 1.5 Flash)
const CHARS_PER_TOKEN = 4;
const DAILY_QUOTA_CHARS = 1_000_000;

export class TranslationMetricsService {
  private totalRequests = 0;
  private googleCloudRequests = 0;
  private geminiRequests = 0;
  private fallbackRequests = 0;
  private cacheHits = 0;
  private cacheMisses = 0;
  private googleCloudCharacters = 0;
  private geminiCharacters = 0;
  private latencySumMs = 0;
  private nonCachedRequests = 0;
  private errorsByProvider: Record<string, number> = {};

  public record(params: {
    providerName: 'GOOGLE_CLOUD_TRANSLATE' | 'GOOGLE_GEMINI_NEURAL' | 'TRADELINK_NEURAL_GLOSSARY';
    textLength: number;
    latencyMs: number;
    cached: boolean;
    error?: boolean;
  }): void {
    this.totalRequests++;

    if (params.cached) {
      this.cacheHits++;
      return;
    }

    this.cacheMisses++;
    this.nonCachedRequests++;
    this.latencySumMs += params.latencyMs;

    if (params.error) {
      this.errorsByProvider[params.providerName] =
        (this.errorsByProvider[params.providerName] ?? 0) + 1;
      return;
    }

    switch (params.providerName) {
      case 'GOOGLE_CLOUD_TRANSLATE':
        this.googleCloudRequests++;
        this.googleCloudCharacters += params.textLength;
        break;
      case 'GOOGLE_GEMINI_NEURAL':
        this.geminiRequests++;
        this.geminiCharacters += params.textLength;
        break;
      default:
        this.fallbackRequests++;
        break;
    }
  }

  public getStats(): TranslationMetricsSnapshot {
    const totalChars = this.googleCloudCharacters + this.geminiCharacters;
    const avgLatencyMs =
      this.nonCachedRequests > 0
        ? Math.round(this.latencySumMs / this.nonCachedRequests)
        : 0;

    const googleCost = (this.googleCloudCharacters / 1_000_000) * GOOGLE_CLOUD_COST_PER_M_CHARS;
    const geminiCost =
      (this.geminiCharacters / CHARS_PER_TOKEN / 1_000_000) * GEMINI_FLASH_COST_PER_M_TOKENS;
    const estimatedCostUsd = Math.round((googleCost + geminiCost) * 100000) / 100000;

    const cacheTotal = this.cacheHits + this.cacheMisses;
    const cacheHitRatePct =
      cacheTotal > 0 ? Math.round((this.cacheHits / cacheTotal) * 10000) / 100 : 0;

    return {
      totalRequests: this.totalRequests,
      googleCloudRequests: this.googleCloudRequests,
      geminiRequests: this.geminiRequests,
      fallbackRequests: this.fallbackRequests,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      cacheHitRatePct,
      googleCloudCharacters: this.googleCloudCharacters,
      geminiCharacters: this.geminiCharacters,
      totalCharacters: totalChars,
      avgLatencyMs,
      errorsByProvider: { ...this.errorsByProvider },
      estimatedCostUsd,
      supportedLanguages: ['fr', 'en', 'ar'],
      engineVersion: 'tradelink-hybrid-v6.2',
      quotaRemainingCharacters: Math.max(0, DAILY_QUOTA_CHARS - totalChars),
    };
  }

  public reset(): void {
    this.totalRequests = 0;
    this.googleCloudRequests = 0;
    this.geminiRequests = 0;
    this.fallbackRequests = 0;
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.googleCloudCharacters = 0;
    this.geminiCharacters = 0;
    this.latencySumMs = 0;
    this.nonCachedRequests = 0;
    this.errorsByProvider = {};
  }

  public async persistToRedis(): Promise<void> {
    try {
      // Import dynamique pour éviter les dépendances circulaires et la compatibilité front
      const { TradeLinkRedisManager } = await import('../../server/database/redis.client');
      const client = (TradeLinkRedisManager as unknown as Record<string, unknown>)[
        'ioRedisClient'
      ] as import('ioredis').Redis | null;
      if (client) {
        await client.set(
          'tl:metrics:translation',
          JSON.stringify(this.getStats()),
          'EX',
          3600
        );
      }
    } catch {
      // Non-critical
    }
  }
}

export const translationMetricsService = new TranslationMetricsService();
