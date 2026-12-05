// ============================================================================
// TRADELINK V6.2 — REDIS TRANSLATION CACHE (L1)
// Uses TradeLinkRedisManager's ioredis connection when available.
// Falls back to in-process Map when Redis is unavailable.
// ============================================================================

import type Redis from 'ioredis';
import { TradeLinkRedisManager } from '../../server/database/redis.client';

export interface CachedTranslation {
  translatedText: string;
  providerName: string;
  sourceLang: string;
  targetLang: string;
  cachedAt: number;
}

const CACHE_KEY_PREFIX = 'tl:trans:';

function getTtlSeconds(): number {
  const val = Number(process.env.TRANSLATION_CACHE_TTL_SECONDS ?? 86400);
  return Number.isFinite(val) && val > 0 ? val : 86400;
}

function isCacheEnabled(): boolean {
  return process.env.TRANSLATION_CACHE_ENABLED !== 'false';
}

// In-process fallback when Redis is unavailable
const inProcessStore = new Map<string, { data: CachedTranslation; expiresAt: number }>();

export class RedisTranslationCache {
  private static instance: RedisTranslationCache | null = null;
  private hits = 0;
  private misses = 0;

  private constructor() {}

  public static getInstance(): RedisTranslationCache {
    if (!RedisTranslationCache.instance) {
      RedisTranslationCache.instance = new RedisTranslationCache();
    }
    return RedisTranslationCache.instance;
  }

  private getRedisClient(): Redis | null {
    // Access the private ioRedisClient — only used for cache operations, never for auth
    return (TradeLinkRedisManager as unknown as Record<string, unknown>)['ioRedisClient'] as Redis | null;
  }

  public async get(cacheKey: string): Promise<CachedTranslation | null> {
    if (!isCacheEnabled()) return null;

    const redisKey = `${CACHE_KEY_PREFIX}${cacheKey}`;
    const client = this.getRedisClient();

    if (client) {
      try {
        const raw = await client.get(redisKey);
        if (raw) {
          this.hits++;
          return JSON.parse(raw) as CachedTranslation;
        }
      } catch {
        // Fall through to in-process cache
      }
    }

    // In-process fallback
    const entry = inProcessStore.get(cacheKey);
    if (entry && Date.now() < entry.expiresAt) {
      this.hits++;
      return entry.data;
    }
    if (entry) inProcessStore.delete(cacheKey);

    // Redis miss + in-process miss → incrémenter misses une seule fois
    this.misses++;
    return null;
  }

  public async set(
    cacheKey: string,
    data: CachedTranslation,
    ttlSeconds = getTtlSeconds()
  ): Promise<void> {
    if (!isCacheEnabled()) return;

    const redisKey = `${CACHE_KEY_PREFIX}${cacheKey}`;
    const json = JSON.stringify(data);
    const client = this.getRedisClient();

    if (client) {
      try {
        await client.set(redisKey, json, 'EX', ttlSeconds);
        return;
      } catch {
        // Fall through to in-process
      }
    }

    inProcessStore.set(cacheKey, {
      data,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  public async invalidate(cacheKey: string): Promise<void> {
    const redisKey = `${CACHE_KEY_PREFIX}${cacheKey}`;
    const client = this.getRedisClient();

    if (client) {
      try {
        await client.del(redisKey);
      } catch {}
    }
    inProcessStore.delete(cacheKey);
  }

  public getStats(): { hits: number; misses: number; hitRatePct: number; inProcessSize: number } {
    const total = this.hits + this.misses;
    return {
      hits: this.hits,
      misses: this.misses,
      hitRatePct: total > 0 ? Math.round((this.hits / total) * 10000) / 100 : 0,
      inProcessSize: inProcessStore.size,
    };
  }

  public clearForTests(): void {
    inProcessStore.clear();
    this.hits = 0;
    this.misses = 0;
  }
}

export const redisTranslationCache = RedisTranslationCache.getInstance();
