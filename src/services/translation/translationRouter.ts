// ============================================================================
// TRADELINK V6.2 — TRANSLATION ROUTER
// Selects the appropriate provider based on text length and availability.
// Rule: text.length <= THRESHOLD → google_cloud, > THRESHOLD → gemini
// ============================================================================

export type TranslationProviderName = 'google_cloud' | 'gemini' | 'fallback';

function getThreshold(): number {
  const val = Number(process.env.TRANSLATION_GEMINI_THRESHOLD_CHARS ?? 150);
  return Number.isFinite(val) && val > 0 ? val : 150;
}

function isGeminiEnabled(): boolean {
  return process.env.TRANSLATION_ENABLE_GEMINI !== 'false';
}

function isGoogleCloudConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY);
}

function isGeminiConfigured(): boolean {
  return Boolean(
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_AI_API_KEY ||
    process.env.GOOGLE_API_KEY
  );
}

export class TranslationRouter {
  private static instance: TranslationRouter | null = null;

  private constructor() {}

  public static getInstance(): TranslationRouter {
    if (!TranslationRouter.instance) {
      TranslationRouter.instance = new TranslationRouter();
    }
    return TranslationRouter.instance;
  }

  public getThreshold(): number {
    return getThreshold();
  }

  public selectProvider(text: string): TranslationProviderName {
    const googleAvailable = isGoogleCloudConfigured();
    const geminiAvailable = isGeminiConfigured() && isGeminiEnabled();

    if (!googleAvailable && !geminiAvailable) {
      return 'fallback';
    }

    const isLong = text.length > getThreshold();

    if (isLong) {
      if (geminiAvailable) return 'gemini';
      if (googleAvailable) return 'google_cloud';
    } else {
      if (googleAvailable) return 'google_cloud';
      if (geminiAvailable) return 'gemini';
    }

    return 'fallback';
  }

  public getFallbackProvider(primary: TranslationProviderName): TranslationProviderName {
    if (primary === 'google_cloud' && isGeminiConfigured() && isGeminiEnabled()) return 'gemini';
    if (primary === 'gemini' && isGoogleCloudConfigured()) return 'google_cloud';
    return 'fallback';
  }
}

export const translationRouter = TranslationRouter.getInstance();
