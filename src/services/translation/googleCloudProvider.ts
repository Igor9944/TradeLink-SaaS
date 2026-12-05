// ============================================================================
// TRADELINK V6.2 — GOOGLE CLOUD TRANSLATION API v2 PROVIDER
// Primary translation engine for short texts (≤ threshold chars).
// REST v2 Basic with API Key authentication — key never exposed in logs.
// ============================================================================

import crypto from 'node:crypto';

export type TranslationLocale = 'fr' | 'en' | 'ar';

export interface GoogleCloudTranslationResult {
  translatedText: string;
  detectedSourceLanguage?: string;
  model?: string;
}

export interface GoogleCloudDetectionResult {
  language: string;
  confidence: number;
  isReliable: boolean;
}

export class GoogleCloudTranslationError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(code: string, message: string, statusCode = 500) {
    super(message);
    this.name = 'GoogleCloudTranslationError';
    this.code = code;
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, GoogleCloudTranslationError.prototype);
  }
}

const GOOGLE_CLOUD_TRANSLATE_BASE = 'https://translation.googleapis.com/language/translate/v2';

function getMaxTextLength(): number {
  const val = Number(process.env.TRANSLATION_MAX_TEXT_LENGTH ?? 50000);
  return Number.isFinite(val) && val > 0 ? val : 50000;
}

function getMaxRetries(): number {
  const val = Number(process.env.TRANSLATION_MAX_RETRIES ?? 3);
  return Number.isFinite(val) && val > 0 ? val : 3;
}

export class GoogleCloudTranslationProvider {
  private static instance: GoogleCloudTranslationProvider | null = null;

  private constructor() {}

  public static getInstance(): GoogleCloudTranslationProvider {
    if (!GoogleCloudTranslationProvider.instance) {
      GoogleCloudTranslationProvider.instance = new GoogleCloudTranslationProvider();
    }
    return GoogleCloudTranslationProvider.instance;
  }

  public isConfigured(): boolean {
    return Boolean(process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY);
  }

  private getApiKey(): string {
    const key = process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY;
    if (!key) {
      throw new GoogleCloudTranslationError(
        'GOOGLE_CLOUD_TRANSLATE_NOT_CONFIGURED',
        'GOOGLE_CLOUD_TRANSLATE_API_KEY is not configured.',
        503
      );
    }
    return key;
  }

  /**
   * Translate text using Google Cloud Translation API v2.
   * API key is never logged or included in error messages.
   */
  public async translate(
    text: string,
    sourceLang: TranslationLocale,
    targetLang: TranslationLocale
  ): Promise<GoogleCloudTranslationResult> {
    if (!text || text.trim().length === 0) {
      return { translatedText: text };
    }

    if (text.length > getMaxTextLength()) {
      throw new GoogleCloudTranslationError(
        'GOOGLE_CLOUD_TRANSLATE_TEXT_TOO_LONG',
        `Text exceeds maximum length of ${getMaxTextLength()} characters.`,
        400
      );
    }

    if (sourceLang === targetLang) {
      return { translatedText: text };
    }

    const apiKey = this.getApiKey();
    const url = `${GOOGLE_CLOUD_TRANSLATE_BASE}?key=${apiKey}`;
    const payload = { q: text, source: sourceLang, target: targetLang, format: 'text' };
    const maxRetries = getMaxRetries();
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        if (response.status === 429 || response.status >= 500) {
          const delay = Math.min(500 * Math.pow(2, attempt - 1), 4000) + crypto.randomInt(0, 100);
          await new Promise((r) => setTimeout(r, delay));
          lastError = new GoogleCloudTranslationError(
            'GOOGLE_CLOUD_TRANSLATE_RATE_LIMITED',
            `Google Cloud Translation API returned HTTP ${response.status}.`,
            response.status
          );
          continue;
        }

        if (response.status === 400) {
          throw new GoogleCloudTranslationError(
            'GOOGLE_CLOUD_TRANSLATE_INVALID_REQUEST',
            'Google Cloud Translation API rejected the request.',
            400
          );
        }

        if (response.status === 403) {
          throw new GoogleCloudTranslationError(
            'GOOGLE_CLOUD_TRANSLATE_FORBIDDEN',
            'Google Cloud Translation API key is invalid or quota exceeded.',
            403
          );
        }

        if (!response.ok) {
          throw new GoogleCloudTranslationError(
            'GOOGLE_CLOUD_TRANSLATE_ERROR',
            `Google Cloud Translation API returned HTTP ${response.status}.`,
            response.status
          );
        }

        const data = await response.json() as {
          data?: {
            translations?: Array<{
              translatedText?: string;
              detectedSourceLanguage?: string;
              model?: string;
            }>;
          };
        };

        const translation = data?.data?.translations?.[0];
        if (!translation?.translatedText) {
          throw new GoogleCloudTranslationError(
            'GOOGLE_CLOUD_TRANSLATE_MALFORMED_RESPONSE',
            'Google Cloud Translation API returned a malformed response.',
            502
          );
        }

        return {
          translatedText: translation.translatedText,
          detectedSourceLanguage: translation.detectedSourceLanguage,
          model: translation.model,
        };
      } catch (err) {
        if (err instanceof GoogleCloudTranslationError && err.statusCode < 500) {
          throw err;
        }
        lastError = err;
        if (attempt < maxRetries) {
          const delay = Math.min(500 * Math.pow(2, attempt - 1), 4000);
          await new Promise((r) => setTimeout(r, delay));
        }
      }
    }

    throw lastError instanceof GoogleCloudTranslationError
      ? lastError
      : new GoogleCloudTranslationError(
          'GOOGLE_CLOUD_TRANSLATE_FAILED',
          `Google Cloud Translation API failed after ${maxRetries} retries.`,
          502
        );
  }

  /**
   * Detect the language of a text using Google Cloud Translation API.
   */
  public async detectLanguage(text: string): Promise<GoogleCloudDetectionResult> {
    if (!text || text.trim().length === 0) {
      return { language: 'fr', confidence: 0, isReliable: false };
    }

    const apiKey = this.getApiKey();
    const url = `${GOOGLE_CLOUD_TRANSLATE_BASE}/detect?key=${apiKey}`;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: text.slice(0, 1000) }),
      });

      if (!response.ok) {
        throw new GoogleCloudTranslationError(
          'GOOGLE_CLOUD_DETECT_ERROR',
          `Language detection failed with HTTP ${response.status}.`,
          response.status
        );
      }

      const data = await response.json() as {
        data?: {
          detections?: Array<Array<{
            language?: string;
            confidence?: number;
            isReliable?: boolean;
          }>>;
        };
      };

      const detection = data?.data?.detections?.[0]?.[0];
      if (!detection?.language) {
        return { language: 'fr', confidence: 0, isReliable: false };
      }

      return {
        language: detection.language,
        confidence: detection.confidence ?? 0,
        isReliable: detection.isReliable ?? false,
      };
    } catch (err) {
      if (err instanceof GoogleCloudTranslationError) throw err;
      throw new GoogleCloudTranslationError(
        'GOOGLE_CLOUD_DETECT_FAILED',
        `Language detection network error.`,
        502
      );
    }
  }
}

export const googleCloudTranslationProvider = GoogleCloudTranslationProvider.getInstance();
