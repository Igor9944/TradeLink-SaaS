// ============================================================================
// TRADELINK V6.2 — TRANSLATION JOB WORKER
// Background processing of translation jobs using setImmediate().
// Non-blocking — does not delay product creation or updates.
// ============================================================================

import { hybridTranslationEngine } from './hybridEngine';
import { translationRepository } from './translationRepository';
import { generateSha256Hash } from '../securityCrypto';

export type TranslationEntityType = 'PRODUCT' | 'CATEGORY' | 'COMPANY' | 'MESSAGE' | 'DOCUMENT';
export type TranslationLocale = 'fr' | 'en' | 'ar';

const TARGET_LOCALES: TranslationLocale[] = ['fr', 'en', 'ar'];
const MAX_JOB_RETRIES = 3;

export interface TranslationJobSpec {
  entityType: TranslationEntityType;
  entityId: string;
  sourceLocale: TranslationLocale;
  fields: Array<{ fieldName: string; sourceText: string }>;
  organizationId?: string;
  requestedById?: string;
}

/**
 * Enqueue a translation job for background processing.
 * Returns immediately — caller is never blocked.
 */
export function enqueueTranslationJob(spec: TranslationJobSpec): void {
  setImmediate(() => {
    processTranslationJob(spec).catch((err) => {
      console.warn('[TranslationJobWorker] Background job error:', (err as Error).message);
    });
  });
}

async function processTranslationJob(spec: TranslationJobSpec): Promise<void> {
  const targetLocales = TARGET_LOCALES.filter((l) => l !== spec.sourceLocale);

  for (const field of spec.fields) {
    if (!field.sourceText || !field.sourceText.trim()) continue;
    const sourceHash = generateSha256Hash(field.sourceText);

    for (const targetLocale of targetLocales) {
      // Skip if translation exists with same source hash
      const existing = await translationRepository.findTranslation(
        spec.entityType,
        spec.entityId,
        field.fieldName,
        targetLocale
      );

      if (
        existing &&
        existing.contentHashSha256 === sourceHash &&
        existing.status === 'TRANSLATED'
      ) {
        continue;
      }

      let success = false;
      let lastError: string | undefined;

      for (let attempt = 1; attempt <= MAX_JOB_RETRIES; attempt++) {
        try {
          const entityTypeForEngine: 'PRODUCT' | 'MESSAGE' | 'DOCUMENT' | undefined =
            spec.entityType === 'PRODUCT' || spec.entityType === 'MESSAGE' || spec.entityType === 'DOCUMENT'
              ? spec.entityType
              : undefined;

          const result = await hybridTranslationEngine.translate({
            text: field.sourceText,
            sourceLang: spec.sourceLocale,
            targetLang: targetLocale,
            entityType: entityTypeForEngine,
            entityId: spec.entityId,
            field: field.fieldName,
          });

          await translationRepository.upsertTranslation({
            entityType: spec.entityType,
            entityId: spec.entityId,
            field: field.fieldName,
            sourceLang: spec.sourceLocale,
            targetLang: targetLocale,
            originalText: field.sourceText,
            translatedText: result.translatedText,
            providerName: result.provenance ?? 'TRADELINK_NEURAL_GLOSSARY',
            engineVersion: result.engineVersion,
            confidenceScore: Number(result.confidenceScore),
            glossaryApplied: result.glossaryApplied,
            contentHashSha256: sourceHash,
            status: 'TRANSLATED',
          });

          success = true;
          break;
        } catch (err) {
          lastError = (err as Error).message;
          if (attempt < MAX_JOB_RETRIES) {
            await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt - 1)));
          }
        }
      }

      if (!success) {
        await translationRepository.upsertTranslation({
          entityType: spec.entityType,
          entityId: spec.entityId,
          field: field.fieldName,
          sourceLang: spec.sourceLocale,
          targetLang: targetLocale,
          originalText: field.sourceText,
          translatedText: field.sourceText, // Fallback to source — content always accessible
          contentHashSha256: sourceHash,
          status: 'ERROR',
          providerName: 'FAILED',
          engineVersion: 'error',
        });
        console.warn(
          `[TranslationJobWorker] Failed ${spec.entityType}:${spec.entityId}:${field.fieldName}:${targetLocale} — ${lastError}`
        );
      }
    }
  }
}
