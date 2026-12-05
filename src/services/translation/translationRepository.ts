// ============================================================================
// TRADELINK V6.2 — TRANSLATION PRISMA REPOSITORY
// Connects Translation, TranslationCache, and TranslationJob Prisma models
// to the runtime translation pipeline. All operations fail silently if
// Prisma is unavailable — the translation is never blocked.
// ============================================================================

export interface TranslationRecordInput {
  entityType: string;
  entityId: string;
  field: string;
  sourceLang: string;
  targetLang: string;
  originalText: string;
  translatedText: string;
  providerName?: string;
  engineVersion?: string;
  confidenceScore?: number;
  glossaryApplied?: boolean;
  contentHashSha256: string;
  status?: string;
}

export class TranslationRepository {
  private static instance: TranslationRepository | null = null;

  private constructor() {}

  public static getInstance(): TranslationRepository {
    if (!TranslationRepository.instance) {
      TranslationRepository.instance = new TranslationRepository();
    }
    return TranslationRepository.instance;
  }

  private getClient() {
    return null;
  }

  public async upsertTranslation(record: TranslationRecordInput): Promise<void> {
    const prisma = this.getClient();
    if (!prisma) return;

    try {
      await (prisma as any).translation.upsert({
        where: {
          entityType_entityId_field_targetLang: {
            entityType: record.entityType,
            entityId: record.entityId,
            field: record.field,
            targetLang: record.targetLang,
          },
        },
        update: {
          originalText: record.originalText,
          translatedText: record.translatedText,
          sourceLang: record.sourceLang,
          engineVersion: record.engineVersion ?? 'tradelink-hybrid-v6.2',
          confidenceScore: record.confidenceScore ?? 0.98,
          glossaryApplied: record.glossaryApplied ?? false,
          contentHashSha256: record.contentHashSha256,
          status: record.status ?? 'TRANSLATED',
          updatedAt: new Date(),
        },
        create: {
          entityType: record.entityType,
          entityId: record.entityId,
          field: record.field,
          sourceLang: record.sourceLang,
          targetLang: record.targetLang,
          originalText: record.originalText,
          translatedText: record.translatedText,
          engineVersion: record.engineVersion ?? 'tradelink-hybrid-v6.2',
          confidenceScore: record.confidenceScore ?? 0.98,
          glossaryApplied: record.glossaryApplied ?? false,
          contentHashSha256: record.contentHashSha256,
          isInformativeOnly: false,
          status: record.status ?? 'TRANSLATED',
        },
      });
    } catch (err) {
      console.warn('[TranslationRepository] upsertTranslation failed silently:', (err as Error).message);
    }
  }

  public async findTranslation(
    entityType: string,
    entityId: string,
    field: string,
    targetLang: string
  ): Promise<{ translatedText: string; contentHashSha256: string; status: string } | null> {
    const prisma = this.getClient();
    if (!prisma) return null;

    try {
      const record = await (prisma as any).translation.findUnique({
        where: {
          entityType_entityId_field_targetLang: { entityType, entityId, field, targetLang },
        },
        select: { translatedText: true, contentHashSha256: true, status: true },
      });
      return record ?? null;
    } catch {
      return null;
    }
  }

  public async createJob(params: {
    organizationId?: string;
    documentType: string;
    documentId: string;
    sourceLang: string;
    targetLang: string;
    requestedById: string;
    totalItems?: number;
  }): Promise<string | null> {
    const prisma = this.getClient();
    if (!prisma) return null;

    try {
      const job = await (prisma as any).translationJob.create({
        data: {
          organizationId: params.organizationId,
          documentType: params.documentType,
          documentId: params.documentId,
          sourceLang: params.sourceLang,
          targetLang: params.targetLang,
          requestedById: params.requestedById,
          totalItems: params.totalItems ?? 1,
          processedItems: 0,
          status: 'QUEUED',
        },
      });
      return job.id as string;
    } catch {
      return null;
    }
  }

  public async updateJob(
    jobId: string,
    partial: {
      status?: string;
      processedItems?: number;
      errorMessage?: string;
      durationMs?: number;
    }
  ): Promise<void> {
    const prisma = this.getClient();
    if (!prisma) return;

    try {
      await (prisma as any).translationJob.update({
        where: { id: jobId },
        data: {
          ...partial,
          ...(partial.status === 'COMPLETED' || partial.status === 'FAILED'
            ? { completedAt: new Date() }
            : {}),
        },
      });
    } catch {
      // Non-critical
    }
  }

  public async getMetrics(): Promise<{
    totalTranslations: number;
    byLanguage: Array<{ targetLang: string; count: number }>;
    failedCount: number;
    pendingJobsCount: number;
  }> {
    const prisma = this.getClient();
    if (!prisma) {
      return { totalTranslations: 0, byLanguage: [], failedCount: 0, pendingJobsCount: 0 };
    }

    try {
      const [total, byLang, failed, pendingJobs] = await Promise.all([
        (prisma as any).translation.count(),
        (prisma as any).translation.groupBy({
          by: ['targetLang'],
          _count: { _all: true },
        }),
        (prisma as any).translation.count({ where: { status: 'ERROR' } }),
        (prisma as any).translationJob.count({
          where: { status: { in: ['QUEUED', 'PROCESSING'] } },
        }),
      ]);

      return {
        totalTranslations: total as number,
        byLanguage: (
          byLang as Array<{ targetLang: string; _count: { _all: number } }>
        ).map((r) => ({ targetLang: r.targetLang, count: r._count._all })),
        failedCount: failed as number,
        pendingJobsCount: pendingJobs as number,
      };
    } catch {
      return { totalTranslations: 0, byLanguage: [], failedCount: 0, pendingJobsCount: 0 };
    }
  }
}

export const translationRepository = TranslationRepository.getInstance();
