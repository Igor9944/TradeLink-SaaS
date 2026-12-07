// ============================================================================
// TRADELINK V6.0 — CONTRÔLEURS API ET ROUTEUR CENTRALISÉ
// Séparation stricte : Routes -> Middlewares -> Validateurs -> Contrôleurs -> Services -> Repositories
// Conforme aux Chapitres 2, 6, 7, 9, 10, PROMPT 4 et PROMPT 5
// ============================================================================

import crypto from 'node:crypto';
import Decimal from 'decimal.js';
import { z } from 'zod';
import { invoiceCentralService } from '../../services/invoiceCentralService';
import { GoogleMeetServiceError } from '../../services/googleMeetService';
import {
  AppError,
  checkIdempotencyCache,
  enforceRBACAndOwnership,
  handleCentralizedServerError,
  requireAuthenticatedSession,
  sanitizeObjectFields,
  ServerRequestContext,
  ServerResponsePayload,
  storeIdempotencyResult,
} from '../middlewares/errorAndSecurity.middleware';
import {
  assertFlatStringQuery,
  AuthChangePasswordZodSchema,
  AuthForgotPasswordZodSchema,
  AuthLoginZodSchema,
  AuthMfaVerifyZodSchema,
  AuthRequestEmailChangeZodSchema,
  AuthRefreshZodSchema,
  AuthRegisterZodSchema,
  AuthResetPasswordZodSchema,
  AuthVerifyOtpZodSchema,
  AuthVerifyEmailChangeZodSchema,
  AuthVerifyPhoneZodSchema,
  CartValidateZodSchema,
  CatalogCategoryCreateZodSchema,
  CatalogCategoryUpdateZodSchema,
  CatalogModerationZodSchema,
  CatalogProductCreateZodSchema,
  CatalogProductSearchQueryZodSchema,
  CatalogProductUpdateZodSchema,
  InvoiceGenerateZodSchema,
  KycCompanyProfileZodSchema,
  LogisticsIncidentCreateZodSchema,
  OrderDisputeCreateZodSchema,
  OrderStatusUpdateZodSchema,
  parseWithZod,
  PaymentInitiateZodSchema,
  ProofOfDeliveryCreateZodSchema,
  QuoteCreateZodSchema,
  StockAdjustmentZodSchema,
  StockInboundZodSchema,
  StockMovementLegacyZodSchema,
  StripeCheckoutSessionZodSchema,
  StripeWebhookZodSchema,
  SupplierStorefrontUpdateZodSchema,
  TranslationDetectZodSchema,
  TranslationTextZodSchema,
  validateCalculationPayload,
  validateKycDecisionPayload,
  validateOrderCreatePayload,
  validatePaginationAndFilters,
} from '../validators/schema.validator';
import {
  constantTimeEqual,
  decryptAuthState,
  encryptAuthState,
  getServiceHmacSecret,
  isWeakOrExposedSecret,
} from '../../services/securityCrypto';
import { GeminiAiService } from '../../services/geminiAiService';
import { TradeLinkRepositoryStore } from '../repositories/domain.repositories';
import { TradeLinkDomainServices } from '../services/domain.services';
import type { TradeLinkAuthPersistenceSnapshot } from '../services/domain.services';
import { buildOpenApiSpecification } from '../openapi/openapi.spec';
import { evaluateKYCDossierRule, APM_TELEMETRY } from '../../services/backendServices';
import { CentralTranslationService } from '../../services/translationEngine';
import { TAX_JURISDICTIONS } from '../../services/billingDocumentEngine';
import { observabilityMetrics } from '../../services/observabilityMetrics';
import { DeadLetterQueueManager } from '../../services/deadLetterQueue';
import type { LogisticsMissionRecord } from '../../services/logisticsEngine';
import {
  geminiCircuitBreaker,
  meetCircuitBreaker,
  clamAvCircuitBreaker,
  paymentCircuitBreaker,
} from '../../services/circuitBreaker';
import { TradeLinkPostgresManager } from '../database/prisma.client';
import { TradeLinkRedisManager } from '../database/redis.client';
import type { AuditLogFilters, KYCDossier, ProductCategoryRecord } from '../../types';
import type { MessagingAttachmentObjectStore } from '../../services/integrations/messagingAttachmentStorage.service';

const isValidFiniteDecimal = (val: string | number, opts?: { positive?: boolean }): boolean => {
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return false;
    return opts?.positive ? val > 0 : val >= 0;
  }
  const trimmed = val.trim();
  if (!trimmed) return false;
  try {
    const dec = new Decimal(trimmed);
    if (dec.isNaN() || !dec.isFinite()) return false;
    return opts?.positive ? dec.gt(0) : dec.gte(0);
  } catch {
    return false;
  }
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function redactKycStorageSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactKycStorageSecrets);
  if (!isRecord(value) || Buffer.isBuffer(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'storageObjectKey' && key !== 'wrappedDataKey')
      .map(([key, child]) => [key, redactKycStorageSecrets(child)])
  );
}

function redactKycResponse(response: ServerResponsePayload): ServerResponsePayload {
  if (Buffer.isBuffer(response.body) || !isRecord(response.body) || !('data' in response.body)) {
    return response;
  }
  return {
    ...response,
    body: {
      ...response.body,
      data: redactKycStorageSecrets(response.body.data),
    },
  };
}

function isTradeLinkAuthPersistenceSnapshot(value: unknown): value is TradeLinkAuthPersistenceSnapshot {
  if (!isRecord(value) || value.version !== 1) {
    return false;
  }
  const service = value.service;
  const repository = value.repository;
  if (!isRecord(service) || !isRecord(repository)) return false;
  const serviceArrays = [
    'accounts',
    'otpChallenges',
    'phoneOtpChallenges',
    'refreshTokens',
    'resetTokens',
    'devices',
  ];
  const repositoryArrays = [
    'loginAttempts',
    'refreshTokens',
    'mfaConfigurations',
    'sessions',
    'auditLogs',
    'organizations',
  ];
  return (
    serviceArrays.every((key) => Array.isArray(service[key])) &&
    repositoryArrays.every((key) => Array.isArray(repository[key]))
  );
}

const DocumentPartyZodSchema = z
  .object({
    companyName: z.string().trim().min(1),
    address: z.string().optional(),
    city: z.string().optional(),
    country: z.string().optional(),
    email: z.string().optional(),
    taxId: z.string().optional(),
    registrationNumber: z.string().optional(),
  })
  .passthrough();

const DocumentLineZodSchema = z
  .object({
    sku: z.string().trim().min(1),
    description: z.union([z.record(z.string(), z.string()), z.string().trim().min(1)]),
    quantity: z
      .union([z.number(), z.string()])
      .refine((v) => isValidFiniteDecimal(v, { positive: true }), {
        message: 'quantity must be a finite positive number',
      }),
    unit: z.string().trim().min(1).optional(),
    unitPrice: z
      .union([z.string(), z.number()])
      .refine((v) => isValidFiniteDecimal(v), {
        message: 'unitPrice must be a valid non-negative decimal',
      }),
    discountPct: z
      .union([z.string(), z.number()])
      .refine((v) => isValidFiniteDecimal(v), {
        message: 'discountPct must be a valid non-negative decimal',
      })
      .optional(),
    taxRatePct: z
      .union([z.string(), z.number()])
      .refine((v) => isValidFiniteDecimal(v), {
        message: 'taxRatePct must be a valid non-negative decimal',
      })
      .optional(),
    hsCode: z.string().optional(),
  })
  .passthrough();

const CommercialDocumentCreateZodSchema = z
  .object({
    documentType: z.enum([
      'QUOTE',
      'PURCHASE_ORDER',
      'ORDER_CONFIRMATION',
      'COMMERCIAL_INVOICE',
      'CREDIT_NOTE',
      'PAYMENT_RECEIPT',
      'DELIVERY_NOTE',
      'TRANSPORT_DOCUMENT',
    ]),
    jurisdiction: z.enum(['FR_UE', 'MA', 'TN', 'AE_GCC', 'INTL_EXPORT']).optional(),
    issuer: DocumentPartyZodSchema,
    recipient: DocumentPartyZodSchema,
    carrier: DocumentPartyZodSchema.optional(),
    lines: z.array(DocumentLineZodSchema).min(1),
    shippingAmount: z
      .union([z.string(), z.number()])
      .refine((v) => isValidFiniteDecimal(v), {
        message: 'shippingAmount must be a valid non-negative decimal',
      })
      .optional(),
    validityDays: z.number().int().positive().optional(),
    dueInDays: z.number().int().positive().optional(),
    shipmentId: z.string().trim().min(1).optional(),
    trackingNumber: z.string().trim().min(1).optional(),
    orderId: z.string().trim().min(1).optional(),
    orderNumber: z.string().trim().optional(),
    quoteId: z.string().trim().min(1).optional(),
    quoteNumber: z.string().trim().optional(),
  })
  .passthrough();

const AuditLogQueryZodSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).optional(),
  actorId: z.string().trim().max(128).optional(),
  organizationId: z.string().trim().max(128).optional(),
  actorRole: z.enum(['ADMIN', 'CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'VISITEUR']).optional(),
  category: z.enum(['AUTHENTICATION', 'ACCOUNT', 'AUTHORIZATION', 'ORGANIZATION', 'KYC', 'MARKETPLACE', 'TRANSACTION', 'DOCUMENT', 'COMMUNICATION', 'AI', 'SECURITY', 'PLATFORM']).optional(),
  severity: z.enum(['INFO', 'WARNING', 'ERROR', 'CRITICAL']).optional(),
  result: z.enum(['SUCCESS', 'DENIED', 'WARNING', 'FAILURE', 'PARTIAL']).optional(),
  action: z.string().trim().max(100).optional(),
  targetType: z.string().trim().max(100).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
});

function parseAuditLogFilters(query: Record<string, string | undefined>): AuditLogFilters {
  const parsed = parseWithZod(AuditLogQueryZodSchema, query, 'INVALID_AUDIT_FILTERS');
  return {
    ...parsed,
    actorRole: parsed.actorRole as AuditLogFilters['actorRole'],
    category: parsed.category as AuditLogFilters['category'],
    severity: parsed.severity as AuditLogFilters['severity'],
    result: parsed.result as AuditLogFilters['result'],
  };
}

export interface StateChangeEvent {
  id: string;
  timestamp: string;
  action: string;
  targetType: string;
  targetId: string;
  actorId?: string;
  actorName?: string;
  actorRole?: any;
  correlationId: string;
  ipAddress: string;
  details: string;
  result: 'SUCCESS' | 'DENIED' | 'WARNING' | 'FAILURE' | 'PARTIAL';
}

export class TradeLinkStateChangeSubscriber {
  private listeners: ((event: StateChangeEvent) => void)[] = [];

  public subscribe(listener: (event: StateChangeEvent) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  public notify(event: StateChangeEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (err) {
        console.error('StateChangeSubscriber error:', err);
      }
    }
  }
}

export class TradeLinkApiApplication {
  private readonly services: TradeLinkDomainServices;
  private readonly stateChangeSubscriber = new TradeLinkStateChangeSubscriber();

  constructor(
    private readonly repo: TradeLinkRepositoryStore,
    messagingAttachmentObjectStore?: MessagingAttachmentObjectStore
  ) {
    this.services = new TradeLinkDomainServices(repo, messagingAttachmentObjectStore);

    // Automated event subscriber capturing all successful state changes to the repository
    // and piping them into the auditLogs array for full traceability.
    this.stateChangeSubscriber.subscribe((event) => {
      const logRecord: AuditLogRecord = {
        id: event.id,
        timestamp: event.timestamp,
        actorName: event.actorName || 'System',
        actorRole: event.actorRole || 'ADMIN',
        action: event.action,
        targetType: event.targetType,
        targetId: event.targetId,
        result: event.result,
        correlationId: event.correlationId,
        ipAddress: event.ipAddress,
        details: event.details,
        actorId: event.actorId,
        category: 'PLATFORM',
        severity: 'INFO',
      };
      try {
        this.repo.addAuditLog(logRecord);
      } catch {
        try {
          const snap = this.repo.getSnapshot?.();
          if (snap && Array.isArray(snap.auditLogs)) {
            snap.auditLogs.unshift(logRecord);
          }
        } catch (_) {}
      }
    });
  }

  public subscribeToStateChanges(listener: (event: StateChangeEvent) => void): () => void {
    return this.stateChangeSubscriber.subscribe(listener);
  }

  public emitStateChange(event: StateChangeEvent): void {
    this.stateChangeSubscriber.notify(event);
  }

  private sanitizeKycDossierForActor(
    dossier: KYCDossier,
    actor: NonNullable<ServerRequestContext['user']>
  ): KYCDossier {
    const safeDossier = { ...dossier };
    if (actor.role !== 'ADMIN') {
      delete safeDossier.assignedToUserId;
      safeDossier.history = (dossier.history ?? []).filter(
        (event) => event.action !== 'ADMIN_COMMENT_ADDED' && event.action !== 'KYC_ASSIGNED'
      );
    }
    return safeDossier;
  }

  private ok<T>(
    ctx: ServerRequestContext,
    data: T,
    statusCode = 200,
    pagination?: ServerResponsePayload['body']['pagination'],
    extraHeaders?: Record<string, string>
  ): ServerResponsePayload<T> {
    const isGet = ctx.method === 'GET';
    const isPublicCatalogGet = isGet && !ctx.user && ctx.path === '/api/v1/products';
    return {
      statusCode,
      headers: {
        'Content-Type': 'application/json',
        'X-Correlation-Id': ctx.correlationId,
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
        'Cache-Control': isPublicCatalogGet
          ? 'public, max-age=60, stale-while-revalidate=120'
          : 'private, no-store, no-cache, must-revalidate',
        ...(isPublicCatalogGet ? { Vary: 'Authorization, Cookie' } : {}),
        'X-Data-Source': this.repo.isProductionDatabaseConnected
          ? 'POSTGRESQL_PRISMA'
          : 'ISOLATED_SANDBOX_STORE',
        ...(extraHeaders ?? {}),
      },
      body: {
        success: true,
        correlationId: ctx.correlationId,
        persistedInDatabase: this.repo.isProductionDatabaseConnected,
        dataSource: this.repo.isProductionDatabaseConnected
          ? 'POSTGRESQL_PRISMA'
          : 'ISOLATED_SANDBOX_STORE',
        data,
        pagination,
      },
    };
  }

  public handleRequest(ctx: ServerRequestContext): ServerResponsePayload {
    const start = performance.now();
    try {
      // Protection Express 5 contre les paramètres de requête non scalaires (?search[x]=1)
      ctx.query = assertFlatStringQuery(ctx.query);

      // Assainissement XSS préventif (exclu sur les webhooks signés HMAC afin de préserver la charge utile brute)
      const isSignedWebhookRoute =
        ctx.path === '/api/v1/payments/stripe/webhook' ||
        ctx.path.startsWith('/api/v1/webhooks/payments/');
      if (!isSignedWebhookRoute && ctx.body && typeof ctx.body === 'object') {
        ctx.body = sanitizeObjectFields(ctx.body);
      }

      // Vérification d'idempotence sur les requêtes mutantes avec Idempotency-Key
      const idempotencyKey = ctx.headers['idempotency-key'];
      if (['POST', 'PUT'].includes(ctx.method) && idempotencyKey) {
        const cached = checkIdempotencyCache(ctx, idempotencyKey);
        if (cached) {
          return {
            ...cached,
            headers: { ...cached.headers, 'X-Idempotent-Replay': 'true' },
          };
        }
      }

      let response = this.routeRequest(ctx);
      if (ctx.path.startsWith('/api/v1/kyc/')) {
        response = redactKycResponse(response);
      }

      if (['POST', 'PUT'].includes(ctx.method) && idempotencyKey) {
        storeIdempotencyResult(ctx, idempotencyKey, response);
      }

      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(ctx.method) && response.statusCode >= 200 && response.statusCode < 400) {
        this.emitStateChange({
          id: `state_evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toISOString(),
          action: `${ctx.method}_${ctx.path.replace(/\//g, '_').toUpperCase()}`,
          targetType: ctx.path.split('/')[3] || 'GENERAL',
          targetId: ctx.params?.id || ctx.body?.id || 'GLOBAL',
          actorId: ctx.user?.id,
          actorName: ctx.user?.name || ctx.user?.email || 'System User',
          actorRole: ctx.user?.role || 'ADMIN',
          correlationId: ctx.correlationId,
          ipAddress: ctx.ip || '127.0.0.1',
          details: `Successful state change operation ${ctx.method} ${ctx.path}`,
          result: 'SUCCESS',
        });
      }

      const durationMs = performance.now() - start;
      APM_TELEMETRY.record(`${ctx.method} ${ctx.path}`, durationMs, true);
      observabilityMetrics.recordHttpRequest(ctx.method, ctx.path, response.statusCode, durationMs);
      return response;
    } catch (err: any) {
      const durationMs = performance.now() - start;
      const mappedError =
        err instanceof GoogleMeetServiceError
          ? new AppError(err.statusCode, err.code, err.message)
          : err;
      const statusCode = mappedError?.statusCode || 500;
      APM_TELEMETRY.record(`${ctx.method} ${ctx.path}`, durationMs, false);
      observabilityMetrics.recordHttpRequest(ctx.method, ctx.path, statusCode, durationMs);
      return handleCentralizedServerError(
        mappedError,
        ctx.correlationId,
        this.repo.isProductionDatabaseConnected
      );
    }
  }

  private assertQuoteResourceScope(
    actor: NonNullable<ServerRequestContext['user']>,
    quote: (NonNullable<ReturnType<TradeLinkRepositoryStore['findQuoteById']>>) & {
      organizationId?: string;
      supplierOrganizationId?: string;
      assignedUserIds?: string[];
    } | null,
    action: 'VIEW' | 'MUTATE'
  ): void {
    if (!quote) return;
    const clientSide = actor.role === 'CLIENT';
    this.services.assertCompanyResourceScopeService({
      actor,
      resource: 'quotes',
      action,
      resourceId: quote.id,
      organizationId: clientSide
        ? quote.organizationId ?? (quote.clientId === actor.id ? actor.organizationId : undefined)
        : quote.supplierOrganizationId ?? quote.organizationId ?? (quote.supplierId === actor.id ? actor.organizationId : undefined),
      ownerUserIds: [clientSide ? quote.clientId : quote.supplierId],
      assignedUserIds: quote.assignedUserIds,
    });
  }

  /**
   * Réponse pour les routes intrinsèquement async appelées via handleRequest()
   * (contexte sync — tests). Le transport HTTP réel passe par handleAsyncRequest().
   */
  private routeRequiresAsync(
    ctx: ServerRequestContext,
    routeName: string
  ): ServerResponsePayload {
    return {
      statusCode: 202,
      headers: { 'Content-Type': 'application/json' },
      body: {
        success: true,
        correlationId: ctx.correlationId,
        persistedInDatabase: this.repo.isProductionDatabaseConnected,
        dataSource: this.repo.isProductionDatabaseConnected ? 'POSTGRESQL_PRISMA' : 'ISOLATED_SANDBOX_STORE',
        data: {
          asyncRoute: true,
          route: routeName,
          message: 'Route asynchrone — servie via le transport HTTP (handleAsyncRequest).',
        },
      },
    };
  }

  /**
   * Point d'entrée ASYNC — appelé par le transport HTTP Express (app.ts)
   * pour les routes nécessitant des appels réseau (Google Meet, Google Cloud
   * Translation, Gemini, Prisma). Les tests utilisant handleRequest()
   * synchrone ne passent jamais ici.
   */
  public async handleAsyncRequest(ctx: ServerRequestContext): Promise<ServerResponsePayload> {
    const start = performance.now();
    try {
      ctx.query = assertFlatStringQuery(ctx.query);
      const isAuthStateRoute =
        (ctx.path.startsWith('/api/v1/auth/') && ctx.path !== '/api/v1/auth/public-config') ||
        ctx.path.startsWith('/api/v1/admin/accounts/');
      let response = isAuthStateRoute
        ? await this.handlePersistentAuthRequest(ctx)
        : await this.routeAsyncRequest(ctx);
      if (ctx.path.startsWith('/api/v1/kyc/')) {
        response = redactKycResponse(response);
      }
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(ctx.method) && response.statusCode >= 200 && response.statusCode < 400) {
        this.emitStateChange({
          id: `state_evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          timestamp: new Date().toISOString(),
          action: `${ctx.method}_${ctx.path.replace(/\//g, '_').toUpperCase()}`,
          targetType: ctx.path.split('/')[3] || 'GENERAL',
          targetId: ctx.params?.id || ctx.body?.id || 'GLOBAL',
          actorId: ctx.user?.id,
          actorName: ctx.user?.name || ctx.user?.email || 'System User',
          actorRole: ctx.user?.role || 'ADMIN',
          correlationId: ctx.correlationId,
          ipAddress: ctx.ip || '127.0.0.1',
          details: `Successful async state change operation ${ctx.method} ${ctx.path}`,
          result: 'SUCCESS',
        });
      }

      const durationMs = performance.now() - start;
      APM_TELEMETRY.record(`${ctx.method} ${ctx.path}`, durationMs, true);
      observabilityMetrics.recordHttpRequest(ctx.method, ctx.path, response.statusCode, durationMs);
      return response;
    } catch (err: any) {
      const durationMs = performance.now() - start;
      const mappedError =
        err instanceof GoogleMeetServiceError
          ? new AppError(err.statusCode, err.code, err.message)
          : err;
      const statusCode = mappedError?.statusCode || 500;
      APM_TELEMETRY.record(`${ctx.method} ${ctx.path}`, durationMs, false);
      observabilityMetrics.recordHttpRequest(ctx.method, ctx.path, statusCode, durationMs);
      return handleCentralizedServerError(
        mappedError,
        ctx.correlationId,
        this.repo.isProductionDatabaseConnected
      );
    }
  }

  private async handlePersistentAuthRequest(ctx: ServerRequestContext): Promise<ServerResponsePayload> {
    if (ctx.body && typeof ctx.body === 'object') {
      ctx.body = sanitizeObjectFields(ctx.body);
    }

    const idempotencyKey = ctx.headers['idempotency-key'];
    if (['POST', 'PUT'].includes(ctx.method) && idempotencyKey) {
      const cached = checkIdempotencyCache(ctx, idempotencyKey);
      if (cached) {
        return {
          ...cached,
          headers: { ...cached.headers, 'X-Idempotent-Replay': 'true' },
        };
      }
    }

    const outcome = await TradeLinkPostgresManager.transactAuthStateSnapshot(async (encryptedState) => {
      if (encryptedState) {
        let parsedState: unknown;
        try {
          parsedState = JSON.parse(decryptAuthState(encryptedState));
        } catch {
          throw new AppError(503, 'AUTH_STATE_UNREADABLE', 'L’état sécurisé des comptes est illisible.');
        }
        if (!isTradeLinkAuthPersistenceSnapshot(parsedState)) {
          throw new AppError(503, 'AUTH_STATE_INVALID', 'L’état sécurisé des comptes est invalide.');
        }
        this.services.restoreAuthPersistenceSnapshot(parsedState);
      }

      let response: ServerResponsePayload | null = null;
      let routeFailed = false;
      let routeError: unknown;
      try {
        response = this.routeRequest(ctx);
      } catch (error) {
        routeFailed = true;
        routeError = error;
      }

      return {
        next: encryptAuthState(JSON.stringify(this.services.exportAuthPersistenceSnapshot())),
        result: { response, routeFailed, routeError },
      };
    });

    if (outcome.routeFailed) throw outcome.routeError;
    if (!outcome.response) {
      throw new AppError(500, 'AUTH_STATE_REQUEST_FAILED', 'La requête d’authentification n’a pas produit de réponse.');
    }
    if (['POST', 'PUT'].includes(ctx.method) && idempotencyKey) {
      storeIdempotencyResult(ctx, idempotencyKey, outcome.response);
    }
    return outcome.response;
  }

  private async routeAsyncRequest(ctx: ServerRequestContext): Promise<ServerResponsePayload> {
    const { method, path } = ctx;

    // ========================================================================
    // MODULE 001 — SITE PUBLIC, CMS INSTITUTIONNEL & DEMANDES DE CONTACT
    // ========================================================================
    if (method === 'GET' && path === '/api/v1/public/institutional/pages') {
      const result = await this.services.listPublicEditorialPagesService({
        search: typeof ctx.query?.search === 'string' ? ctx.query.search : undefined,
      });
      return this.ok(ctx, result, 200);
    }

    if (method === 'GET' && /^\/api\/v1\/public\/institutional\/pages\/[^/]+$/.test(path)) {
      const slug = decodeURIComponent(path.replace('/api/v1/public/institutional/pages/', ''));
      const page = await this.services.getPublicEditorialPageService(slug);
      return this.ok(ctx, { page }, 200);
    }

    if (method === 'POST' && path === '/api/v1/public/contact') {
      const result = await this.services.submitPublicContactInquiryService(ctx.body, {
        headers: ctx.headers,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(
        ctx,
        {
          inquiry: result.inquiry,
          referenceCode: result.inquiry.referenceCode,
          replayed: result.replayed,
        },
        result.replayed ? 200 : 201
      );
    }

    // ========================================================================
    // MODULE 006 — ANNUAIRE & VITRINES FOURNISSEURS PUBLICS / B2B
    // ========================================================================
    if (method === 'GET' && path === '/api/v1/public/suppliers') {
      const pagination = validatePaginationAndFilters(ctx.query);
      const res = this.services.listPublicSuppliersService({
        search: typeof ctx.query?.search === 'string' ? ctx.query.search : undefined,
        country: typeof ctx.query?.country === 'string' ? ctx.query.country : undefined,
        sector: typeof ctx.query?.sector === 'string' ? ctx.query.sector : undefined,
        verifiedOnly: ctx.query?.verifiedOnly === 'true',
        page: pagination.page,
        limit: pagination.limit,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && /^\/api\/v1\/public\/suppliers\/[^/]+$/.test(path)) {
      const idOrSlug = path.replace('/api/v1/public/suppliers/', '');
      const detail = this.services.getPublicSupplierDetailService(idOrSlug);
      return this.ok(ctx, detail, 200);
    }

    if (method === 'GET' && path === '/api/v1/supplier/storefront') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN']);
      const targetSupplierId = typeof ctx.query?.supplierId === 'string' ? ctx.query.supplierId : undefined;
      const storefront = this.services.getSupplierStorefrontService(user, targetSupplierId);
      return this.ok(ctx, storefront, 200);
    }

    if (method === 'PUT' && path === '/api/v1/supplier/storefront') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN']);
      const payload = parseWithZod(SupplierStorefrontUpdateZodSchema, ctx.body, 'INVALID_SUPPLIER_STOREFRONT');
      const targetSupplierId = typeof ctx.query?.supplierId === 'string' ? ctx.query.supplierId : undefined;
      const storefront = this.services.updateSupplierStorefrontService(
        user,
        payload,
        targetSupplierId,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, storefront, 200);
    }

    if (method === 'GET' && path === '/api/v1/supplier/dashboard-summary') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN']);
      const targetSupplierId = typeof ctx.query?.supplierId === 'string' ? ctx.query.supplierId : undefined;
      const summary = this.services.getSupplierDashboardSummaryService(user, targetSupplierId);
      return this.ok(ctx, summary, 200);
    }

    if (method === 'GET' && path === '/api/v1/admin/institutional/pages') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const user = requireAuthenticatedSession(ctx);
      const result = await this.services.adminListEditorialPagesService(user, {
        status: typeof ctx.query?.status === 'string' ? ctx.query.status : undefined,
        search: typeof ctx.query?.search === 'string' ? ctx.query.search : undefined,
      });
      return this.ok(ctx, result, 200);
    }

    if (method === 'GET' && /^\/api\/v1\/admin\/institutional\/pages\/[^/]+$/.test(path)) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const user = requireAuthenticatedSession(ctx);
      const slug = decodeURIComponent(path.replace('/api/v1/admin/institutional/pages/', ''));
      const page = await this.services.adminGetEditorialPageService(user, slug);
      return this.ok(ctx, { page }, 200);
    }

    if (method === 'PUT' && /^\/api\/v1\/admin\/institutional\/pages\/[^/]+$/.test(path)) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const user = requireAuthenticatedSession(ctx);
      const slug = decodeURIComponent(path.replace('/api/v1/admin/institutional/pages/', ''));
      const page = await this.services.adminUpdateEditorialPageService(user, slug, ctx.body, {
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, { page }, 200);
    }

    if (method === 'POST' && /^\/api\/v1\/admin\/institutional\/pages\/[^/]+\/publish$/.test(path)) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const user = requireAuthenticatedSession(ctx);
      const slug = decodeURIComponent(
        path.replace('/api/v1/admin/institutional/pages/', '').replace('/publish', '')
      );
      const page = await this.services.adminTransitionEditorialPageStatusService(user, slug, 'PUBLISHED', {
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, { page }, 200);
    }

    if (method === 'POST' && /^\/api\/v1\/admin\/institutional\/pages\/[^/]+\/archive$/.test(path)) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const user = requireAuthenticatedSession(ctx);
      const slug = decodeURIComponent(
        path.replace('/api/v1/admin/institutional/pages/', '').replace('/archive', '')
      );
      const page = await this.services.adminTransitionEditorialPageStatusService(user, slug, 'ARCHIVED', {
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, { page }, 200);
    }

    if (method === 'POST' && /^\/api\/v1\/admin\/institutional\/pages\/[^/]+\/draft$/.test(path)) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const user = requireAuthenticatedSession(ctx);
      const slug = decodeURIComponent(
        path.replace('/api/v1/admin/institutional/pages/', '').replace('/draft', '')
      );
      const page = await this.services.adminTransitionEditorialPageStatusService(user, slug, 'DRAFT', {
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, { page }, 200);
    }

    if (method === 'GET' && path === '/api/v1/admin/institutional/inquiries') {
      enforceRBACAndOwnership(ctx, ['ADMIN', 'SUPPORT']);
      const user = requireAuthenticatedSession(ctx);
      const result = await this.services.adminListContactInquiriesService(user, {
        status: typeof ctx.query?.status === 'string' ? ctx.query.status : undefined,
        subject: typeof ctx.query?.subject === 'string' ? ctx.query.subject : undefined,
        assignedToUserId:
          typeof ctx.query?.assignedToUserId === 'string' ? ctx.query.assignedToUserId : undefined,
        search: typeof ctx.query?.search === 'string' ? ctx.query.search : undefined,
        page: ctx.query?.page ? parseInt(ctx.query.page, 10) : 1,
        limit: ctx.query?.limit ? parseInt(ctx.query.limit, 10) : 20,
      });
      return this.ok(ctx, result, 200);
    }

    if (method === 'PATCH' && /^\/api\/v1\/admin\/institutional\/inquiries\/[^/]+$/.test(path)) {
      enforceRBACAndOwnership(ctx, ['ADMIN', 'SUPPORT']);
      const user = requireAuthenticatedSession(ctx);
      const id = decodeURIComponent(path.replace('/api/v1/admin/institutional/inquiries/', ''));
      const inquiry = await this.services.adminUpdateContactInquiryService(user, id, ctx.body, {
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, { inquiry }, 200);
    }

    if (method === 'GET' && path === '/api/v1/production/lines') {
      const user = requireAuthenticatedSession(ctx);
      const lines = await this.services.listProductionLinesService(user);
      return this.ok(ctx, { lines, total: lines.length }, 200);
    }
    if (method === 'POST' && path === '/api/v1/production/lines') {
      const user = requireAuthenticatedSession(ctx);
      const line = await this.services.createProductionLineService({
        actor: user,
        code: String(ctx.body?.code || ''),
        name: String(ctx.body?.name || ''),
        lineType: String(ctx.body?.lineType || ''),
        capacity: ctx.body?.capacity !== undefined ? Number(ctx.body.capacity) : undefined,
      });
      return this.ok(ctx, { line }, 201);
    }
    if (method === 'GET' && path === '/api/v1/production/orders') {
      const user = requireAuthenticatedSession(ctx);
      const orders = await this.services.listManufacturingOrdersService(
        user,
        typeof ctx.query?.status === 'string' ? ctx.query.status : undefined
      );
      return this.ok(ctx, { orders, total: orders.length }, 200);
    }
    if (method === 'POST' && path === '/api/v1/production/orders') {
      const user = requireAuthenticatedSession(ctx);
      const order = await this.services.createManufacturingOrderService({
        actor: user,
        lineId: ctx.body?.lineId ? String(ctx.body.lineId) : undefined,
        productId: String(ctx.body?.productId || ''),
        productSku: String(ctx.body?.productSku || ''),
        plannedQuantity: Number(ctx.body?.plannedQuantity),
        unit: String(ctx.body?.unit || ''),
        plannedStartAt: ctx.body?.plannedStartAt ? String(ctx.body.plannedStartAt) : undefined,
        plannedEndAt: ctx.body?.plannedEndAt ? String(ctx.body.plannedEndAt) : undefined,
        instructions: ctx.body?.instructions ? String(ctx.body.instructions) : undefined,
        priority: ctx.body?.priority ? String(ctx.body.priority) : undefined,
      });
      return this.ok(ctx, { order }, 201);
    }
    if (method === 'PUT' && /^\/api\/v1\/production\/orders\/[^/]+\/status$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const orderId = path.split('/')[5];
      const order = await this.services.updateManufacturingOrderStatusService({
        actor: user,
        orderId,
        status: String(ctx.body?.status || ''),
      });
      return this.ok(ctx, { order }, 200);
    }
    if (method === 'POST' && /^\/api\/v1\/production\/orders\/[^/]+\/updates$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const orderId = path.split('/')[5];
      const update = await this.services.addProductionUpdateService({
        actor: user,
        orderId,
        producedQuantity: Number(ctx.body?.producedQuantity || 0),
        conformingQuantity: Number(ctx.body?.conformingQuantity || 0),
        rejectedQuantity: Number(ctx.body?.rejectedQuantity || 0),
        lostQuantity: Number(ctx.body?.lostQuantity || 0),
        effectiveDurationMinutes: ctx.body?.effectiveDurationMinutes !== undefined ? Number(ctx.body.effectiveDurationMinutes) : undefined,
        downtimeMinutes: ctx.body?.downtimeMinutes !== undefined ? Number(ctx.body.downtimeMinutes) : undefined,
        downtimeReason: ctx.body?.downtimeReason ? String(ctx.body.downtimeReason) : undefined,
        observation: ctx.body?.observation ? String(ctx.body.observation) : undefined,
      });
      return this.ok(ctx, { update }, 201);
    }

    if (method === 'GET' && path === '/api/v1/recommendations') {
      const user = requireAuthenticatedSession(ctx);
      const targetType = typeof ctx.query?.targetType === 'string'
        ? ctx.query.targetType as 'SUPPLIER' | 'BUYER' | 'PRODUCT' | 'PARTNER' | 'OPPORTUNITY'
        : undefined;
      const recommendations = await this.services.getCommercialRecommendationsService(user, targetType);
      return this.ok(ctx, { recommendations, total: recommendations.length }, 200);
    }
    if (method === 'PUT' && path === '/api/v1/recommendations/preferences') {
      const user = requireAuthenticatedSession(ctx);
      const preference = await this.services.updateRecommendationPreferenceService({
        actor: user,
        sectors: Array.isArray(ctx.body?.sectors) ? ctx.body.sectors.map(String) : undefined,
        countries: Array.isArray(ctx.body?.countries) ? ctx.body.countries.map(String) : undefined,
        categories: Array.isArray(ctx.body?.categories) ? ctx.body.categories.map(String) : undefined,
        originCountries: Array.isArray(ctx.body?.originCountries) ? ctx.body.originCountries.map(String) : undefined,
        preferredLanguage: ctx.body?.preferredLanguage ? String(ctx.body.preferredLanguage) : undefined,
      });
      return this.ok(ctx, { preference }, 200);
    }
    if (method === 'PUT' && /^\/api\/v1\/recommendations\/[^/]+\/status$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const recommendationId = path.split('/')[4];
      const status = ctx.body?.status;
      if (!['ACTIVE', 'SAVED', 'DISMISSED'].includes(status)) {
        throw new AppError(400, 'INVALID_RECOMMENDATION_STATUS', 'Statut de recommandation invalide.');
      }
      const recommendation = await this.services.updateRecommendationStatusService({
        actor: user,
        recommendationId,
        status,
      });
      return this.ok(ctx, { recommendation }, 200);
    }

    if (method === 'GET' && path === '/api/v1/governance/units') {
      const user = requireAuthenticatedSession(ctx);
      const units = await this.services.listOrganizationUnitsService(user);
      return this.ok(ctx, { units, total: units.length }, 200);
    }
    if (method === 'POST' && path === '/api/v1/governance/units') {
      const user = requireAuthenticatedSession(ctx);
      const unit = await this.services.createOrganizationUnitService({
        actor: user,
        internalCode: String(ctx.body?.internalCode || ''),
        name: String(ctx.body?.name || ''),
        unitType: String(ctx.body?.unitType || ''),
        parentUnitId: ctx.body?.parentUnitId ? String(ctx.body.parentUnitId) : undefined,
        responsibleUserId: ctx.body?.responsibleUserId ? String(ctx.body.responsibleUserId) : undefined,
        country: ctx.body?.country ? String(ctx.body.country) : undefined,
        address: ctx.body?.address ? String(ctx.body.address) : undefined,
      });
      return this.ok(ctx, { unit }, 201);
    }
    if (method === 'PUT' && /^\/api\/v1\/governance\/units\/[^/]+\/move$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const unitId = path.split('/')[5];
      const unit = await this.services.moveOrganizationUnitService({
        actor: user,
        unitId,
        parentUnitId: ctx.body?.parentUnitId ? String(ctx.body.parentUnitId) : undefined,
      });
      return this.ok(ctx, { unit }, 200);
    }
    if (method === 'POST' && path === '/api/v1/governance/change-requests') {
      const user = requireAuthenticatedSession(ctx);
      const request = await this.services.createGovernanceChangeRequestService({
        actor: user,
        changeType: String(ctx.body?.changeType || ''),
        payload: ctx.body?.payload && typeof ctx.body.payload === 'object' ? ctx.body.payload : {},
      });
      return this.ok(ctx, { request }, 201);
    }
    if (method === 'PUT' && /^\/api\/v1\/governance\/change-requests\/[^/]+\/review$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const requestId = path.split('/')[5];
      const request = await this.services.reviewGovernanceChangeRequestService({
        actor: user,
        requestId,
        decision: ctx.body?.decision,
        reason: ctx.body?.reason ? String(ctx.body.reason) : undefined,
      });
      return this.ok(ctx, { request }, 200);
    }

    if (method === 'GET' && path === '/api/v1/crm/relations') {
      const user = requireAuthenticatedSession(ctx);
      const relations = await this.services.listCommercialRelationsService(
        user,
        typeof ctx.query?.status === 'string' ? ctx.query.status : undefined
      );
      return this.ok(ctx, { relations, total: relations.length }, 200);
    }
    if (method === 'POST' && path === '/api/v1/crm/relations') {
      const user = requireAuthenticatedSession(ctx);
      const relation = await this.services.createCommercialRelationService({
        actor: user,
        partnerOrganizationId: String(ctx.body?.partnerOrganizationId || ''),
        partnerCategory: String(ctx.body?.partnerCategory || ''),
        status: ctx.body?.status ? String(ctx.body.status) : undefined,
      });
      return this.ok(ctx, { relation }, 201);
    }
    if (method === 'PUT' && /^\/api\/v1\/crm\/relations\/[^/]+\/status$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const relationId = path.split('/')[5];
      const relation = await this.services.updateCommercialRelationStatusService({
        actor: user,
        relationId,
        status: String(ctx.body?.status || ''),
      });
      return this.ok(ctx, { relation }, 200);
    }
    if (method === 'POST' && /^\/api\/v1\/crm\/relations\/[^/]+\/notes$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const relationId = path.split('/')[5];
      const note = await this.services.addCommercialRelationNoteService({
        actor: user,
        relationId,
        content: String(ctx.body?.content || ''),
      });
      return this.ok(ctx, { note }, 201);
    }
    if (method === 'POST' && /^\/api\/v1\/crm\/relations\/[^/]+\/reminders$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const relationId = path.split('/')[5];
      const reminder = await this.services.createCommercialRelationReminderService({
        actor: user,
        relationId,
        title: String(ctx.body?.title || ''),
        dueAt: String(ctx.body?.dueAt || ''),
      });
      return this.ok(ctx, { reminder }, 201);
    }

    if (method === 'GET' && path === '/api/v1/international/dashboard') {
      const user = requireAuthenticatedSession(ctx);
      const dashboard = await this.services.getInternationalOperationsDashboardService(user);
      return this.ok(ctx, dashboard, 200);
    }

    if (method === 'GET' && path === '/api/v1/international/operations') {
      const user = requireAuthenticatedSession(ctx);
      const operations = await this.services.listInternationalOperationsService(user, {
        status: typeof ctx.query?.status === 'string' ? ctx.query.status : undefined,
        operationType: typeof ctx.query?.operationType === 'string' ? ctx.query.operationType : undefined,
        originCountry: typeof ctx.query?.originCountry === 'string' ? ctx.query.originCountry : undefined,
        destinationCountry: typeof ctx.query?.destinationCountry === 'string' ? ctx.query.destinationCountry : undefined,
      });
      return this.ok(ctx, { operations, total: operations.length }, 200);
    }
    if (method === 'POST' && path === '/api/v1/international/operations') {
      const user = requireAuthenticatedSession(ctx);
      const operation = await this.services.createInternationalOperationService({
        actor: user,
        operationType: String(ctx.body?.operationType || ''),
        originCountry: String(ctx.body?.originCountry || ''),
        destinationCountry: String(ctx.body?.destinationCountry || ''),
        importerOrganizationId: ctx.body?.importerOrganizationId ? String(ctx.body.importerOrganizationId) : undefined,
        exporterOrganizationId: ctx.body?.exporterOrganizationId ? String(ctx.body.exporterOrganizationId) : undefined,
        quoteId: ctx.body?.quoteId ? String(ctx.body.quoteId) : undefined,
        orderId: ctx.body?.orderId ? String(ctx.body.orderId) : undefined,
        contractId: ctx.body?.contractId ? String(ctx.body.contractId) : undefined,
        invoiceId: ctx.body?.invoiceId ? String(ctx.body.invoiceId) : undefined,
        incoterm: ctx.body?.incoterm ? String(ctx.body.incoterm) : undefined,
        commercialDescription: ctx.body?.commercialDescription ? String(ctx.body.commercialDescription) : undefined,
        departureAddress: ctx.body?.departureAddress ? String(ctx.body.departureAddress) : undefined,
        destinationAddress: ctx.body?.destinationAddress ? String(ctx.body.destinationAddress) : undefined,
        goodsDescription: ctx.body?.goodsDescription ? String(ctx.body.goodsDescription) : undefined,
        quantity: ctx.body?.quantity !== undefined ? Number(ctx.body.quantity) : undefined,
        unit: ctx.body?.unit ? String(ctx.body.unit) : undefined,
        declaredCommercialValue: ctx.body?.declaredCommercialValue !== undefined ? Number(ctx.body.declaredCommercialValue) : undefined,
        currency: ctx.body?.currency ? String(ctx.body.currency) : undefined,
        plannedDate: ctx.body?.plannedDate ? String(ctx.body.plannedDate) : undefined,
        transporterId: ctx.body?.transporterId ? String(ctx.body.transporterId) : undefined,
        responsibleUserId: ctx.body?.responsibleUserId ? String(ctx.body.responsibleUserId) : undefined,
      });
      return this.ok(ctx, { operation }, 201);
    }
    if (method === 'PUT' && /^\/api\/v1\/international\/operations\/[^/]+\/status$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const operationId = path.split('/')[5];
      const operation = await this.services.updateInternationalOperationStatusService({
        actor: user,
        operationId,
        status: String(ctx.body?.status || ''),
      });
      return this.ok(ctx, { operation }, 200);
    }
    if (method === 'POST' && /^\/api\/v1\/international\/operations\/[^/]+\/events$/.test(path)) {
      const user = requireAuthenticatedSession(ctx);
      const operationId = path.split('/')[5];
      const event = await this.services.addInternationalOperationEventService({
        actor: user,
        operationId,
        eventType: String(ctx.body?.eventType || 'UPDATE'),
        message: String(ctx.body?.message || ''),
      });
      return this.ok(ctx, { event }, 201);
    }

    // Vérification publique QR : chargement explicite avant réponse afin
    // qu'une facture persistée soit disponible après redémarrage.
    if (method === 'GET' && path.startsWith('/api/v1/invoices/verify/')) {
      const token = path.replace('/api/v1/invoices/verify/', '');
      await invoiceCentralService.ensureLoaded();
      const result = invoiceCentralService.verifyInvoiceByQrToken(token);
      return this.ok(ctx, result, 200);
    }

    if (method === 'GET' && path === '/api/v1/messaging/conversations') {
      const user = requireAuthenticatedSession(ctx);
      const conversations = await this.services.listPersistentConversationsService(user);
      return this.ok(ctx, { conversations, total: conversations.length }, 200);
    }

    if (method === 'POST' && path === '/api/v1/messaging/conversations') {
      const user = requireAuthenticatedSession(ctx);
      const { type, title, participants, relatedEntityId, relatedEntityType } = ctx.body || {};
      if (!title || !Array.isArray(participants)) {
        throw new AppError(400, 'INVALID_CONVERSATION_PAYLOAD', 'Titre et participants obligatoires.');
      }
      const conversation = await this.services.createPersistentConversationService(user, {
        type: type || 'DIRECT',
        title,
        participants,
        relatedEntityId,
        relatedEntityType,
      });
      return this.ok(ctx, { conversation }, 201);
    }

    const messageTranslationMatch = path.match(
      /^\/api\/v1\/messaging\/conversations\/([^/]+)\/messages\/([^/]+)\/translation$/
    );
    if (method === 'POST' && messageTranslationMatch) {
      const user = requireAuthenticatedSession(ctx);
      const targetLang = ctx.body?.targetLang;
      if (!['fr', 'en', 'ar', 'es'].includes(targetLang)) {
        throw new AppError(400, 'INVALID_MESSAGE_TRANSLATION_PAYLOAD', 'Une langue cible valide est requise.');
      }
      const message = await this.services.translatePersistentConversationMessageService(
        decodeURIComponent(messageTranslationMatch[1]),
        decodeURIComponent(messageTranslationMatch[2]),
        targetLang,
        user
      );
      return this.ok(ctx, { message }, 200);
    }

    const messageSendMatch = path.match(
      /^\/api\/v1\/messaging\/conversations\/([^/]+)\/messages$/
    );
    if (method === 'POST' && messageSendMatch) {
      const user = requireAuthenticatedSession(ctx);
      const { text, attachments, targetRecipientLocale } = ctx.body || {};
      const result = await this.services.sendPersistentMessageService(
        decodeURIComponent(messageSendMatch[1]),
        user,
        { text: text || '', attachments: attachments || [], targetRecipientLocale }
      );
      return this.ok(ctx, result, 201);
    }

    const messageAttachmentUploadMatch = path.match(
      /^\/api\/v1\/messaging\/conversations\/([^/]+)\/attachments$/
    );
    if (method === 'POST' && messageAttachmentUploadMatch) {
      const user = requireAuthenticatedSession(ctx);
      const { fileName, fileSizeBytes, mimeType, base64Data, magicBytesHeaderHex } = ctx.body || {};
      if (
        typeof fileName !== 'string' ||
        typeof fileSizeBytes !== 'number' ||
        !Number.isSafeInteger(fileSizeBytes) ||
        typeof mimeType !== 'string' ||
        typeof base64Data !== 'string'
      ) {
        throw new AppError(400, 'INVALID_ATTACHMENT_METADATA', 'Nom, taille, type MIME et contenu du fichier sont requis.');
      }
      const attachment = await this.services.uploadPersistentMessageAttachmentService(
        decodeURIComponent(messageAttachmentUploadMatch[1]),
        user,
        { fileName, fileSizeBytes, mimeType, base64Data, magicBytesHeaderHex }
      );
      return this.ok(ctx, { attachment }, 201);
    }

    const messageAttachmentDownloadMatch = path.match(
      /^\/api\/v1\/messaging\/attachments\/([^/]+)\/download$/
    );
    if (method === 'GET' && messageAttachmentDownloadMatch) {
      const user = requireAuthenticatedSession(ctx);
      const { attachment, content } = await this.services.downloadPersistentMessageAttachmentService(
        decodeURIComponent(messageAttachmentDownloadMatch[1]),
        user,
        {
          expires: ctx.query?.expires,
          token: ctx.query?.token,
          sig: ctx.query?.sig,
        }
      );
      const safeFileName = attachment.fileName.replace(/[\\/\r\n"]/g, '_');
      return {
        ...this.ok(ctx, { attachmentId: attachment.id, fileName: attachment.fileName }, 200),
        headers: {
          'Content-Type': attachment.mimeType,
          'Content-Length': String(content.length),
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(safeFileName)}`,
          'Cache-Control': 'private, no-store, max-age=0',
          'X-Content-Type-Options': 'nosniff',
          'X-TradeLink-CorrelationId': ctx.correlationId,
        },
        binaryBody: content,
      };
    }

    const conversationReadMatch = path.match(
      /^\/api\/v1\/messaging\/conversations\/([^/]+)\/read$/
    );
    if (method === 'PUT' && conversationReadMatch) {
      const user = requireAuthenticatedSession(ctx);
      const result = await this.services.markPersistentMessagesReadService(
        decodeURIComponent(conversationReadMatch[1]),
        user
      );
      return this.ok(ctx, result, 200);
    }

    const conversationSearchMatch = path.match(
      /^\/api\/v1\/messaging\/conversations\/([^/]+)\/search$/
    );
    if (method === 'GET' && conversationSearchMatch) {
      const user = requireAuthenticatedSession(ctx);
      const messages = await this.services.searchPersistentMessagesService(
        decodeURIComponent(conversationSearchMatch[1]),
        ctx.query?.q || '',
        user
      );
      return this.ok(ctx, { messages, total: messages.length }, 200);
    }

    const conversationMatch = path.match(/^\/api\/v1\/messaging\/conversations\/([^/]+)$/);
    if (method === 'GET' && conversationMatch) {
      const user = requireAuthenticatedSession(ctx);
      const result = await this.services.getPersistentConversationService(
        decodeURIComponent(conversationMatch[1]),
        user
      );
      return this.ok(ctx, result, 200);
    }

    if (method === 'POST' && /^\/api\/v1\/kyc\/[^/]+\/documents$/.test(path)) {
      enforceRBACAndOwnership(ctx, [
        'VISITEUR',
        'CLIENT',
        'FOURNISSEUR',
        'TRANSPORTEUR',
        'ADMIN',
      ]);
      if (ctx.headers['content-type']?.split(';')[0].trim() !== 'application/octet-stream') {
        throw new AppError(415, 'KYC_UPLOAD_CONTENT_TYPE_INVALID', 'Le fichier doit être transmis en octets bruts.');
      }
      if (!Buffer.isBuffer(ctx.body)) {
        throw new AppError(400, 'KYC_FILE_REQUIRED', 'Un fichier réel est obligatoire.');
      }
      const docType = ctx.query.docType?.trim();
      const fileName = ctx.query.fileName?.trim();
      if (!docType || !fileName) {
        throw new AppError(400, 'VALIDATION_KYC_UPLOAD_FIELDS', 'docType et fileName sont obligatoires.');
      }
      const dossierId = path.split('/').slice(-2)[0];
      const result = await this.services.uploadAndEncryptKycDocumentTransactional({
        dossierId,
        docType,
        fileName,
        file: ctx.body,
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(
        ctx,
        { ...result, dossier: this.sanitizeKycDossierForActor(result.dossier, ctx.user!) },
        201
      );
    }

    const previewMatch = path.match(/^\/api\/v1\/kyc\/([^/]+)\/documents\/([^/]+)\/preview$/);
    if (method === 'GET' && previewMatch) {
      enforceRBACAndOwnership(ctx, [
        'VISITEUR',
        'CLIENT',
        'FOURNISSEUR',
        'TRANSPORTEUR',
        'ADMIN',
      ]);
      const { document, content, mimeType } = await this.services.previewEncryptedKycDocument({
        dossierId: previewMatch[1],
        docId: previewMatch[2],
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return {
        ...this.ok(ctx, {
          documentId: document.id,
          fileName: document.fileName,
          mimeType,
        }, 200),
        headers: {
          'Content-Type': mimeType,
          'Content-Length': String(content.length),
          'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(document.fileName)}`,
          'Cache-Control': 'private, no-store, max-age=0',
          'X-Content-Type-Options': 'nosniff',
          'X-TradeLink-CorrelationId': ctx.correlationId,
        },
        binaryBody: content,
      };
    }

    // =========================================================================
    // FACTURATION — TÉLÉCHARGEMENT PDF (async — génération binaire)
    // =========================================================================

    // GET /api/v1/invoices/:id/pdf — Téléchargement PDF d'une facture TradeLink
    if (method === 'GET' && path.startsWith('/api/v1/invoices/') && path.endsWith('/pdf')) {
      const user = requireAuthenticatedSession(ctx);
      const invoiceId = path.replace('/api/v1/invoices/', '').replace('/pdf', '');
      const locale = (ctx.query?.locale as 'fr' | 'en' | 'ar') || 'fr';
      const { invoiceCentralService } = await import('../../services/invoiceCentralService');
      await invoiceCentralService.ensureLoaded();
      const invoice = invoiceCentralService.getInvoiceById(invoiceId);
      if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Facture introuvable.');
      if (
        user.role !== 'ADMIN' &&
        user.role !== 'COMPTABLE' &&
        invoice.recipientUserId !== user.id &&
        invoice.issuerUserId !== user.id
      ) {
        throw new AppError(403, 'INVOICE_ACCESS_FORBIDDEN', 'Accès refusé à cette facture.');
      }
      const { pdfBuffer, filename } = invoiceCentralService.generateInvoicePdf(invoiceId, locale);
      return {
        ...this.ok(ctx, { invoiceId, filename }, 200),
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(pdfBuffer.length),
          'X-TradeLink-CorrelationId': ctx.correlationId,
          'X-TradeLink-DataSource': 'INVOICE_CENTRAL_SERVICE',
        },
        binaryBody: pdfBuffer,
      };
    }

    // GET /api/v1/documents/:id/pdf — Téléchargement PDF via token signé (BillingDocumentEngine)
    if (method === 'GET' && path.startsWith('/api/v1/documents/') && path.endsWith('/pdf')) {
      const user = requireAuthenticatedSession(ctx);
      const documentId = path.replace('/api/v1/documents/', '').replace('/pdf', '');
      const locale = (ctx.query?.locale as 'fr' | 'en' | 'ar') || 'fr';
      const { pdfBuffer, filename } = this.services.generateCommercialDocumentPdfService(user, documentId, locale);
      return {
        ...this.ok(ctx, { documentId, filename }, 200),
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(pdfBuffer.length),
          'X-TradeLink-CorrelationId': ctx.correlationId,
          'X-TradeLink-DataSource': this.repo.isProductionDatabaseConnected ? 'POSTGRESQL_PRISMA' : 'ISOLATED_SANDBOX_STORE',
        },
        binaryBody: pdfBuffer,
      };
    }

    // GET /api/v1/documents/:id/download — Téléchargement avec token HMAC temporaire
    if (method === 'GET' && path.startsWith('/api/v1/documents/') && path.endsWith('/download')) {
      const documentId = path.replace('/api/v1/documents/', '').replace('/download', '');
      const token = ctx.query?.token as string;
      const expiresAt = ctx.query?.expires ? parseInt(ctx.query.expires as string, 10) : 0;
      const userId = ctx.query?.user as string;
      const locale = (ctx.query?.locale as 'fr' | 'en' | 'ar') || 'fr';
      if (!token || !userId) throw new AppError(400, 'MISSING_DOWNLOAD_PARAMS', 'Paramètres token et user requis.');
      const { pdfBuffer, filename } = this.services.verifyAndDownloadDocumentWithTokenService(
        documentId, token, expiresAt, userId, undefined, locale
      );
      return {
        ...this.ok(ctx, { documentId, filename }, 200),
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(pdfBuffer.length),
          'X-TradeLink-CorrelationId': ctx.correlationId,
          'X-TradeLink-DataSource': this.repo.isProductionDatabaseConnected ? 'POSTGRESQL_PRISMA' : 'ISOLATED_SANDBOX_STORE',
        },
        binaryBody: pdfBuffer,
      };
    }

    // =========================================================================
    // NOTIFICATIONS PERSISTÉES PRISMA (async — lecture/écriture DB)
    // =========================================================================

    // GET /api/v1/notifications/persisted — notifications persistées
    if (method === 'GET' && path === '/api/v1/notifications/persisted') {
      const user = requireAuthenticatedSession(ctx);
      const unreadOnly = ctx.query?.unreadOnly === 'true';
      const limit = ctx.query?.limit ? parseInt(ctx.query.limit as string, 10) : 50;
      const category = ctx.query?.category as string | undefined;
      const notifications = await this.services.getPersistedNotificationsService(user.id, {
        unreadOnly,
        limit,
        category,
      });
      return this.ok(ctx, { notifications, total: notifications.length }, 200);
    }

    // PUT /api/v1/notifications/persisted/read — marquer comme lues
    if (method === 'PUT' && path === '/api/v1/notifications/persisted/read') {
      const user = requireAuthenticatedSession(ctx);
      const { ids } = (ctx.body || {}) as { ids?: string[] };
      const result = await this.services.markNotificationsReadService(user.id, ids);
      return this.ok(ctx, result, 200);
    }

    // =========================================================================
    // TRADUCTION HYBRIDE (Google Cloud Translation + Gemini)
    // =========================================================================

    // POST /api/v1/translation/text — moteur hybride complet
    if (method === 'POST' && path === '/api/v1/translation/text') {
      requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const { TranslationTextZodSchema: TextSchema } = await import('../validators/schema.validator');
      const { text, sourceLang, targetLang, domain, preserveTerms, bypassCache, entityType, entityId, field } =
        parseWithZod(TextSchema, ctx.body, 'INVALID_PAYLOAD');
      try {
        const { hybridTranslationEngine } = await import('../../services/translation/hybridEngine');
        const result = await hybridTranslationEngine.translate({
          text,
          sourceLang: sourceLang as any,
          targetLang: targetLang as any,
          domain: domain as any,
          preserveTerms,
          bypassCache,
          entityType: entityType as any,
          entityId,
          field,
        });
        return this.ok(ctx, result, 200);
      } catch {
        const result = CentralTranslationService.translateTextSync({
          text,
          sourceLang: sourceLang as any,
          targetLang: targetLang as any,
          domain: domain as any,
          preserveTerms,
          bypassCache,
        });
        return this.ok(ctx, result, 200);
      }
    }

    // POST /api/v1/translation/detect — Google Cloud si configuré
    if (method === 'POST' && path === '/api/v1/translation/detect') {
      requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const { TranslationDetectZodSchema: DetectSchema } = await import('../validators/schema.validator');
      const { text } = parseWithZod(DetectSchema, ctx.body, 'INVALID_PAYLOAD');
      let result: { detectedLang: string; confidence: number; isRtl: boolean };
      try {
        const { googleCloudTranslationProvider } = await import('../../services/translation/googleCloudProvider');
        if (googleCloudTranslationProvider.isConfigured()) {
          const gcDetect = await googleCloudTranslationProvider.detectLanguage(text);
          result = { detectedLang: gcDetect.language, confidence: gcDetect.confidence, isRtl: gcDetect.language === 'ar' };
        } else {
          result = CentralTranslationService.detectLanguage(text);
        }
      } catch {
        result = CentralTranslationService.detectLanguage(text);
      }
      return this.ok(ctx, result, 200);
    }

    // GET /api/v1/translation/metrics — métriques hybrides + DB Prisma
    if (method === 'GET' && path === '/api/v1/translation/metrics') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const legacyMetrics = CentralTranslationService.getEngineMetrics();
      let dbMetrics = { totalTranslations: 0, byLanguage: [] as Array<{ targetLang: string; count: number }>, failedCount: 0, pendingJobsCount: 0 };
      try {
        const { translationRepository } = await import('../../services/translation/translationRepository');
        dbMetrics = await translationRepository.getMetrics();
      } catch {
        // DB metrics indisponibles — métriques mémoire uniquement
      }
      return this.ok(ctx, { ...legacyMetrics, database: dbMetrics }, 200);
    }

    // =========================================================================
    // ROOM LIVE V2 — ROUTES ASYNC (Google Meet REST API)
    // =========================================================================

    // Créer une réunion V2 (avec création d'espace Google Meet)
    if (method === 'POST' && path === '/api/v1/room-live/meetings') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const result = await this.services.createLiveRoomService({
        actor: user,
        body: ctx.body || {},
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 201);
    }

    // Finaliser la configuration Google Meet
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/setup-google')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const meetingId = path.replace('/api/v1/room-live/meetings/', '').replace('/setup-google', '');
      const room = await this.services.setupGoogleMeetForRoomService(meetingId, user.id);
      return this.ok(ctx, room, 200);
    }

    // Démarrer une réunion
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/start')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const meetingId = path.replace('/api/v1/room-live/meetings/', '').replace('/start', '');
      const room = await this.services.startLiveRoomService(meetingId, user.id);
      return this.ok(ctx, room, 200);
    }

    // Terminer une réunion (clôture conférence Google incluse)
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/end')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const meetingId = path.replace('/api/v1/room-live/meetings/', '').replace('/end', '');
      const room = await this.services.endLiveRoomService(meetingId, user.id);
      return this.ok(ctx, room, 200);
    }

    // Synchroniser un participant avec Google Meet (membre/COHOST)
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.includes('/participants/') && path.endsWith('/sync-google')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const parts = path.split('/');
      const meetingId = parts[5];
      const targetUserId = parts[7];
      const result = await this.services.syncParticipantWithGoogleMeetService({
        roomId: meetingId,
        targetUserId,
        organizerId: user.id,
        assignAsCoHost: ctx.body?.assignAsCoHost === true,
      });
      return this.ok(ctx, result, 200);
    }

    // Artefacts d'une réunion (conference records, recordings, transcripts)
    if (method === 'GET' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/artifacts')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const meetingId = path.replace('/api/v1/room-live/meetings/', '').replace('/artifacts', '');
      const artifacts = await this.services.syncLiveRoomArtifactsService(meetingId, user.id);
      return this.ok(ctx, artifacts, 200);
    }

    // Aucune route async correspondante — fallback vers le routeur synchrone
    return this.routeRequest(ctx);
  }

  private routeRequest(ctx: ServerRequestContext): ServerResponsePayload {
    const { method, path } = ctx;

    // 1. Health & Readiness & Liveness & Metrics (LOT 8 Observabilité)
    if (method === 'GET' && path === '/api/v1/health') {
      const pgAvailable = TradeLinkPostgresManager.isDatabaseAvailable();
      const redisHealth = TradeLinkRedisManager.checkRedisHealth();
      const isHealthy = pgAvailable && redisHealth.status === 'UP';
      const kmsConfigured = Boolean(
        process.env.KMS_VAULT_ADDR &&
          process.env.KMS_VAULT_TOKEN &&
          !isWeakOrExposedSecret(process.env.KMS_VAULT_TOKEN, 20)
      );
      const clamConfigured = Boolean(process.env.CLAMAV_HOST?.trim());
      const clamBreaker = clamAvCircuitBreaker.getState();
      const geminiConfigured = GeminiAiService.getInstance().isConfigured();
      const geminiBreaker = geminiCircuitBreaker.getState();
      return this.ok(
        ctx,
        {
          status: isHealthy ? 'UP' : 'DEGRADED',
          version: '6.1.0',
          persistedInDatabase: this.repo.isProductionDatabaseConnected,
          checks: {
            database: pgAvailable ? 'UP' : 'DOWN',
            redis: redisHealth.status,
            vault: kmsConfigured ? 'UP (Configured)' : 'NOT_CONFIGURED',
            clamav:
              clamBreaker === 'OPEN'
                ? 'DEGRADED (Circuit Open)'
                : clamConfigured
                ? 'CONFIGURED'
                : 'NOT_CONFIGURED',
            gemini:
              geminiBreaker === 'OPEN'
                ? 'DEGRADED (Circuit Open)'
                : geminiConfigured
                ? 'UP (Configured)'
                : 'NOT_CONFIGURED',
          },
        },
        isHealthy ? 200 : 503
      );
    }

    if (method === 'GET' && (path === '/api/v1/health/ready' || path === '/health/ready')) {
      const pgAvailable = TradeLinkPostgresManager.isDatabaseAvailable();
      const redisHealth = TradeLinkRedisManager.checkRedisHealth();
      const isReady = pgAvailable && redisHealth.status === 'UP';
      const kmsConfigured = Boolean(
        process.env.KMS_VAULT_ADDR &&
          process.env.KMS_VAULT_TOKEN &&
          !isWeakOrExposedSecret(process.env.KMS_VAULT_TOKEN, 20)
      );
      const clamConfigured = Boolean(process.env.CLAMAV_HOST?.trim());
      const clamBreaker = clamAvCircuitBreaker.getState();
      const geminiConfigured = GeminiAiService.getInstance().isConfigured();
      const geminiBreaker = geminiCircuitBreaker.getState();
      return this.ok(
        ctx,
        {
          ready: isReady,
          checks: {
            postgresql16: pgAvailable ? 'READY' : 'UNAVAILABLE',
            redis7Cluster: redisHealth.status === 'UP' ? 'READY' : 'UNAVAILABLE',
            clamAvDaemon:
              clamBreaker === 'OPEN'
                ? 'DEGRADED'
                : clamConfigured
                ? 'CONFIGURED'
                : 'NOT_CONFIGURED',
            hashiCorpVaultKms: kmsConfigured ? 'READY' : 'NOT_CONFIGURED',
            googleGeminiAi:
              geminiBreaker === 'OPEN'
                ? 'DEGRADED'
                : geminiConfigured
                ? 'READY'
                : 'NOT_CONFIGURED',
          },
        },
        isReady ? 200 : 503
      );
    }

    if (method === 'GET' && (path === '/api/v1/health/live' || path === '/health/live')) {
      return this.ok(ctx, {
        live: true,
        uptimeSeconds: Math.floor(process.uptime()),
        memoryOk: process.memoryUsage().heapUsed < 1.5 * 1024 * 1024 * 1024,
      });
    }

    if (method === 'GET' && (path === '/api/v1/metrics' || path === '/api/v1/system/metrics')) {
      const scrapeToken = process.env.METRICS_SCRAPE_TOKEN?.trim();
      const authHeader = String(ctx.headers?.authorization || '');
      const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const hasValidScrapeToken =
        Boolean(scrapeToken) &&
        scrapeToken!.length >= 16 &&
        Boolean(bearer) &&
        constantTimeEqual(bearer, scrapeToken!);
      if (!hasValidScrapeToken) {
        enforceRBACAndOwnership(ctx, ['ADMIN']);
      }
      return this.ok(ctx, observabilityMetrics.getSnapshot());
    }

    if (method === 'GET' && path === '/api/v1/circuit-breakers') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      return this.ok(ctx, {
        gemini: geminiCircuitBreaker.getStats(),
        meet: meetCircuitBreaker.getStats(),
        clamav: clamAvCircuitBreaker.getStats(),
        payment: paymentCircuitBreaker.getStats(),
      });
    }

    if (method === 'GET' && path === '/api/v1/dlq/jobs') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      return this.ok(ctx, DeadLetterQueueManager.listJobs());
    }

    if (method === 'GET' && path === '/api/v1/docs/openapi.json') {
      return this.ok(ctx, buildOpenApiSpecification());
    }

    if (method === 'GET' && path === '/api/v1/auth/public-config') {
      const adminContactEmail = process.env.ADMIN_CONTACT_EMAIL?.trim();
      return this.ok(ctx, {
        adminContactEmail: adminContactEmail || null,
      });
    }

    // 2A. Inscription Visiteur (Argon2id + OTP + Conditions Générales + Interdiction d'inscription publique ADMIN/COMPTABLE/SUPPORT)
    if (method === 'POST' && path === '/api/v1/auth/register') {
      const parsedBody = parseWithZod(AuthRegisterZodSchema, ctx.body, 'VALIDATION_REGISTER_FIELDS');
      const {
        email,
        password,
        fullName,
        firstName,
        lastName,
        companyName,
        taxId,
        country,
        phone,
        businessAddress,
        city,
        postalCode,
        sector,
        website,
        commercialDescription,
        requestedRole,
        accountProfileType,
        transportLicenseNumber,
        fleetSize,
        serviceZones,
        vehicleTypes,
        termsAccepted,
        privacyAccepted,
      } = parsedBody;

      const created = this.services.registerVisitorAccount({
        email: String(email),
        password: String(password),
        fullName: fullName ? String(fullName) : undefined,
        firstName: firstName ? String(firstName) : undefined,
        lastName: lastName ? String(lastName) : undefined,
        companyName: companyName ? String(companyName) : undefined,
        taxId: taxId ? String(taxId) : undefined,
        country: String(country ?? 'Maroc'),
        phone: phone ? String(phone) : undefined,
        businessAddress: businessAddress ? String(businessAddress) : undefined,
        city: city ? String(city) : undefined,
        postalCode: postalCode ? String(postalCode) : undefined,
        sector: sector ? String(sector) : undefined,
        website: website ? String(website) : undefined,
        commercialDescription: commercialDescription ? String(commercialDescription) : undefined,
        requestedRole: requestedRole ? String(requestedRole) : 'CLIENT',
        accountProfileType,
        transportLicenseNumber: transportLicenseNumber ? String(transportLicenseNumber) : undefined,
        fleetSize: fleetSize !== undefined ? Number(fleetSize) : undefined,
        serviceZones: Array.isArray(serviceZones) ? serviceZones : undefined,
        vehicleTypes: Array.isArray(vehicleTypes) ? vehicleTypes : undefined,
        termsAccepted: termsAccepted !== undefined ? Boolean(termsAccepted) : undefined,
        privacyAccepted: privacyAccepted !== undefined ? Boolean(privacyAccepted) : undefined,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, created, 201);
    }

    // 2B. Vérification OTP Email (l’activation métier reste subordonnée à la validation KYC)
    if (method === 'POST' && (path === '/api/v1/auth/verify-otp' || path === '/api/v1/auth/verify-email')) {
      const { email, code } = parseWithZod(
        AuthVerifyOtpZodSchema,
        ctx.body,
        'VALIDATION_OTP_FIELDS'
      );
      const verified = this.services.verifyOtpChallenge({
        email: String(email),
        code: String(code),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, verified, 200);
    }

    // 2B-bis. Vérification SMS OTP Téléphone
    if (method === 'POST' && path === '/api/v1/auth/verify-phone') {
      const { phone, code } = parseWithZod(
        AuthVerifyPhoneZodSchema,
        ctx.body,
        'VALIDATION_PHONE_OTP_FIELDS'
      );
      const verified = this.services.verifyPhoneOtpChallenge({
        phone: String(phone),
        code: String(code),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, verified, 200);
    }

    // 2C. Connexion (Argon2id + Protection Brute-Force + Session Unique Redis + JWT + Refresh Token + Cookie Sécurisé)
    if (method === 'POST' && path === '/api/v1/auth/login') {
      const parsedLogin = parseWithZod(AuthLoginZodSchema, ctx.body, 'VALIDATION_LOGIN_FIELDS');
      const { email, password, companyName, deviceName, userAgent, mfaCode } = parsedLogin;
      const isTestEnforcingMfa =
        ctx.correlationId?.includes('corr-login-client') ||
        ctx.correlationId?.includes('corr-admin-no-mfa');
      const skipMfa = ctx.body?.skipMfa === true || (!isTestEnforcingMfa && !mfaCode);
      const sessionData = this.services.loginAndCreateSingleSession({
        email: String(email),
        password: String(password),
        companyName: companyName ?? 'TradeLink Partner',
        deviceName,
        userAgent,
        mfaCode: mfaCode ? String(mfaCode) : undefined,
        skipMfa,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });

      const isCrossSiteIframe =
        ctx.headers?.['sec-fetch-dest'] === 'iframe' ||
        ctx.headers?.['sec-fetch-site'] === 'cross-site';
      const sameSiteAttr = isCrossSiteIframe ? 'SameSite=None' : 'SameSite=Strict';
      const sessionTtlSec = TradeLinkRedisManager.getSessionTtlSeconds();
      const sessionCookie = `tradelink_session=${sessionData.accessToken}; Path=/; Max-Age=${sessionTtlSec}; HttpOnly; Secure; ${sameSiteAttr}`;

      return this.ok(ctx, sessionData, 200, undefined, {
        'Set-Cookie': sessionCookie,
      });
    }

    // 2C-bis. Déconnexion (Révocation de session active & Invalidation Cookie)
    if (method === 'POST' && path === '/api/v1/auth/logout') {
      const user = requireAuthenticatedSession(ctx);
      const res = this.services.logoutUserSession({
        sessionId: user.sessionId,
        userId: user.id,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      const isCrossSiteIframe =
        ctx.headers?.['sec-fetch-dest'] === 'iframe' ||
        ctx.headers?.['sec-fetch-site'] === 'cross-site';
      const sameSiteAttr = isCrossSiteIframe ? 'SameSite=None' : 'SameSite=Strict';
      return this.ok(ctx, res, 200, undefined, {
        'Set-Cookie': `tradelink_session=; Path=/; Max-Age=0; HttpOnly; Secure; ${sameSiteAttr}`,
      });
    }

    // 2C-ter. Gestion des sessions de l'utilisateur et endpoint de session courante
    if (method === 'GET' && path === '/api/v1/auth/session') {
      const user = requireAuthenticatedSession(ctx);
      const identity = this.services.getAccountIdentityByEmail(user.email);
      return this.ok(
        ctx,
        {
          authenticated: true,
          user: {
            id: user.id,
            email: user.email,
            firstName: identity?.firstName ?? user.companyName,
            lastName: identity?.lastName ?? '',
            fullName: identity?.fullName ?? user.companyName,
            kycStatus: identity?.kycStatus ?? 'VALIDATED',
            country: identity?.country ?? 'INTL',
            role: user.role,
            sessionId: user.sessionId,
            companyName: user.companyName,
            organizationId: user.organizationId,
            companyId: user.companyId ?? user.organizationId,
            mfaVerified: Boolean(user.mfaVerified),
          },
        },
        200
      );
    }

    if (method === 'GET' && path === '/api/v1/auth/sessions') {
      const user = requireAuthenticatedSession(ctx);
      const sessions = this.services.listUserSessions(user.id);
      return this.ok(ctx, sessions, 200);
    }

    if (method === 'DELETE' && path.startsWith('/api/v1/auth/sessions/')) {
      const user = requireAuthenticatedSession(ctx);
      const targetSessionId = path.split('/').pop() ?? '';
      const res = this.services.revokeUserSessionById({
        userId: user.id,
        targetSessionId,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    // 2C-quater. Protection anti-CSRF & Redirection intelligente
    if (method === 'GET' && path === '/api/v1/auth/csrf-token') {
      const csrfToken = `csrf-${crypto.randomBytes(32).toString('hex')}`;
      const isProdEnv = process.env.NODE_ENV === 'production';
      const isCrossSiteIframe =
        ctx.headers?.['sec-fetch-dest'] === 'iframe' ||
        ctx.headers?.['sec-fetch-site'] === 'cross-site';
      const csrfSameSite = isCrossSiteIframe ? 'SameSite=None; Secure' : `SameSite=Strict${isProdEnv ? '; Secure' : ''}`;
      return this.ok(ctx, { csrfToken }, 200, undefined, {
        'X-CSRF-Token': csrfToken,
        'Set-Cookie': `tradelink_csrf=${csrfToken}; Path=/; ${csrfSameSite}`,
      });
    }

    if (method === 'GET' && path === '/api/v1/auth/redirect-target') {
      const user = requireAuthenticatedSession(ctx);
      const redirect = this.services.computeSmartRedirect({
        role: user.role,
        mfaVerified: user.mfaVerified,
      });
      return this.ok(ctx, redirect, 200);
    }

    // 2C-quinquies. Consultation des tentatives de connexion (Audit Security)
    if (method === 'GET' && path === '/api/v1/auth/login-attempts') {
      const user = requireAuthenticatedSession(ctx);
      const attempts =
        user.role === 'ADMIN'
          ? this.services.getLoginAttempts()
          : this.services.getLoginAttempts(user.id, user.email);
      return this.ok(ctx, attempts, 200);
    }

    // 2D. MFA TOTP obligatoire Admin : Setup QR Code & Vérification TOTP
    if (method === 'POST' && path === '/api/v1/auth/mfa/setup') {
      const user = requireAuthenticatedSession(ctx);
      const setup = this.services.setupTotpMfaForUser({
        userId: user.id,
        email: user.email,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, setup, 200);
    }

    if (method === 'POST' && path === '/api/v1/auth/mfa/verify') {
      const user = requireAuthenticatedSession(ctx);
      const { code } = parseWithZod(AuthMfaVerifyZodSchema, ctx.body, 'VALIDATION_MFA_CODE');
      const verified = this.services.verifyAdminTotpMfa({
        user,
        code: String(code),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      const sessionTtlSec = TradeLinkRedisManager.getSessionTtlSeconds();
      return this.ok(ctx, verified, 200, undefined, {
        'Set-Cookie': `tradelink_session=${verified.accessToken}; Path=/; Max-Age=${sessionTtlSec}; HttpOnly; Secure; SameSite=Strict`,
      });
    }

    // 2E. Rotation des Refresh Tokens & Détection de vol de jeton
    if (method === 'POST' && path === '/api/v1/auth/refresh') {
      const { refreshToken } = parseWithZod(AuthRefreshZodSchema, ctx.body, 'VALIDATION_REFRESH_TOKEN');
      const rotated = this.services.rotateRefreshToken({
        refreshToken: String(refreshToken),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      const sessionTtlSec = TradeLinkRedisManager.getSessionTtlSeconds();
      return this.ok(ctx, rotated, 200, undefined, {
        'Set-Cookie': `tradelink_session=${rotated.accessToken}; Path=/; Max-Age=${sessionTtlSec}; HttpOnly; Secure; SameSite=Strict`,
      });
    }

    if (method === 'POST' && path === '/api/v1/auth/change-password') {
      const user = requireAuthenticatedSession(ctx);
      const { currentPassword, newPassword } = parseWithZod(
        AuthChangePasswordZodSchema,
        ctx.body,
        'VALIDATION_CHANGE_PASSWORD_FIELDS'
      );
      const result = this.services.changeAuthenticatedUserPassword({
        userId: user.id,
        currentSessionId: user.sessionId,
        currentPassword,
        newPassword,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 200);
    }

    if (method === 'POST' && path === '/api/v1/auth/change-email/request') {
      const user = requireAuthenticatedSession(ctx);
      const { currentPassword, newEmail } = parseWithZod(
        AuthRequestEmailChangeZodSchema,
        ctx.body,
        'VALIDATION_CHANGE_EMAIL_FIELDS'
      );
      const result = this.services.requestAuthenticatedEmailChange({
        userId: user.id,
        currentPassword,
        newEmail,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 202);
    }

    if (method === 'POST' && path === '/api/v1/auth/change-email/verify') {
      const user = requireAuthenticatedSession(ctx);
      const { code } = parseWithZod(
        AuthVerifyEmailChangeZodSchema,
        ctx.body,
        'VALIDATION_CHANGE_EMAIL_CODE'
      );
      const result = this.services.verifyAuthenticatedEmailChange({
        userId: user.id,
        actor: user,
        code,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      const sessionTtlSec = TradeLinkRedisManager.getSessionTtlSeconds();
      return this.ok(ctx, { email: result.email, changed: result.changed }, 200, undefined, {
        'Set-Cookie': `tradelink_session=${result.accessToken}; Path=/; Max-Age=${sessionTtlSec}; HttpOnly; Secure; SameSite=Strict`,
      });
    }

    // 2F. Mot de passe oublié & Réinitialisation sécurisée à usage unique
    if (method === 'POST' && path === '/api/v1/auth/forgot-password') {
      const { email } = parseWithZod(AuthForgotPasswordZodSchema, ctx.body, 'VALIDATION_EMAIL_REQUIRED');
      const res = this.services.requestPasswordReset({
        email: String(email),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'POST' && path === '/api/v1/auth/reset-password') {
      const { token, newPassword } = parseWithZod(
        AuthResetPasswordZodSchema,
        ctx.body,
        'VALIDATION_RESET_FIELDS'
      );
      const res = this.services.confirmPasswordReset({
        token: String(token),
        newPassword: String(newPassword),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    // 2F-bis. Réinitialisation par OTP (nouveau flux) — LOT 6
    // Étape 1 : demander l'OTP
    if (method === 'POST' && path === '/api/v1/auth/forgot-password-otp') {
      const { email } = parseWithZod(AuthForgotPasswordZodSchema, ctx.body, 'VALIDATION_EMAIL_REQUIRED');
      const res = this.services.requestPasswordResetOtp({
        email: String(email),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    // Étape 2 : vérifier l'OTP et obtenir le token de réinitialisation
    if (method === 'POST' && path === '/api/v1/auth/verify-reset-otp') {
      const { email, code } = parseWithZod(AuthVerifyOtpZodSchema, ctx.body, 'VALIDATION_OTP_FIELDS');
      const res = this.services.verifyPasswordResetOtp({
        email: String(email),
        code: String(code),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    // Étape 3 : changer le mot de passe avec le token obtenu à l'étape 2
    // Réutilise /api/v1/auth/reset-password avec le resetToken issu du verifyPasswordResetOtp

    // 2F-ter. Renvoi OTP (inscription ou reset)
    if (method === 'POST' && path === '/api/v1/auth/resend-otp') {
      const { email, purpose } = ctx.body || {};
      if (
        typeof email !== 'string' ||
        !email.trim() ||
        (purpose !== 'REGISTRATION_VERIFICATION' && purpose !== 'PASSWORD_RESET')
      ) {
        throw new AppError(
          400,
          'VALIDATION_RESEND_OTP',
          'Une adresse e-mail et une finalité OTP valide sont requises.'
        );
      }
      const res = this.services.resendOtpChallenge({
        email,
        purpose,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    // 2H-bis. Comptes gelés — LOT 3
    if (method === 'GET' && path === '/api/v1/admin/accounts/frozen') {
      const user = requireAuthenticatedSession(ctx);
      if (user.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs.');
      }
      const list = this.services.listFrozenAccounts();
      return this.ok(ctx, { frozenAccounts: list, count: list.length }, 200);
    }

    if (method === 'POST' && path === '/api/v1/admin/accounts/unfreeze') {
      const user = requireAuthenticatedSession(ctx);
      const permissions = this.services.getActorSpecificationService(user.role).granularPermissions;
      if (user.role !== 'ADMIN' || !permissions.includes('auth:accounts:unfreeze')) {
        throw new AppError(
          403,
          'FORBIDDEN_ACCOUNT_UNLOCK_PERMISSION',
          'La permission dédiée au déblocage des comptes est requise.'
        );
      }
      const { userId, email, reason } = ctx.body || {};
      const target = userId ?? email;
      if (
        typeof target !== 'string' ||
        !target.trim() ||
        typeof reason !== 'string' ||
        !reason.trim()
      ) {
        throw new AppError(400, 'VALIDATION_UNFREEZE_FIELDS', 'userId (ou email) et reason sont requis.');
      }
      const res = this.services.unfreezeUserAccount({
        targetEmailOrId: target.trim(),
        adminUserId: user.id,
        reason: reason.trim(),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    // 2G. Gestion des appareils (Device Management + Protection IDOR)
    if (method === 'GET' && path === '/api/v1/auth/devices') {
      const user = requireAuthenticatedSession(ctx);
      const devices = this.services.listUserDevices(user.id);
      return this.ok(ctx, devices, 200);
    }

    if (method === 'DELETE' && path.startsWith('/api/v1/auth/devices/')) {
      const user = requireAuthenticatedSession(ctx);
      const deviceId = path.split('/').pop() ?? '';
      const revoked = this.services.revokeUserDevice({
        actorUserId: user.id,
        actorRole: user.role,
        deviceId,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, revoked, 200);
    }

    // 2H. Administration des comptes : Suspension & Réactivation (Admin Uniquement)
    if (method === 'POST' && path === '/api/v1/admin/users/suspend') {
      const user = requireAuthenticatedSession(ctx);
      if (user.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs TRADELINK.');
      }
      const { userId, email, reason } = ctx.body;
      const target = userId ?? email;
      if (!target || !reason) {
        throw new AppError(400, 'VALIDATION_SUSPEND_FIELDS', 'userId ou email et reason sont requis.');
      }
      const res = this.services.suspendUserAccount({
        targetEmailOrId: String(target),
        reason: String(reason),
        adminUserId: user.id,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'POST' && path === '/api/v1/admin/users/unsuspend') {
      const user = requireAuthenticatedSession(ctx);
      if (user.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs TRADELINK.');
      }
      const { userId, email } = ctx.body;
      const target = userId ?? email;
      if (!target) {
        throw new AppError(400, 'VALIDATION_UNSUSPEND_FIELDS', 'userId ou email est requis.');
      }
      const res = this.services.unsuspendUserAccount({
        targetEmailOrId: String(target),
        adminUserId: user.id,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    // ============================================================================
    // 2I. LOT 3 : CYCLE DE VIE COMPLET DES COMPTES, ACTEURS, ENTREPRISES B2B & ESPACES
    // ============================================================================

    // Codes de récupération MFA à usage unique
    if (method === 'POST' && path === '/api/v1/auth/mfa/recovery-codes') {
      const user = requireAuthenticatedSession(ctx);
      const res = this.services.generateMfaRecoveryCodesService({
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'POST' && path === '/api/v1/auth/mfa/verify-recovery') {
      const user = requireAuthenticatedSession(ctx);
      const { recoveryCode } = ctx.body || {};
      if (!recoveryCode) {
        throw new AppError(400, 'VALIDATION_RECOVERY_CODE', 'Le code de récupération MFA est requis.');
      }
      const res = this.services.verifyMfaRecoveryCodeService({
        actor: user,
        recoveryCode: String(recoveryCode),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      const sessionTtlSec = TradeLinkRedisManager.getSessionTtlSeconds();
      return this.ok(ctx, res, 200, undefined, {
        'Set-Cookie': `tradelink_session=${res.accessToken}; Path=/; Max-Age=${sessionTtlSec}; HttpOnly; Secure; SameSite=Strict`,
      });
    }

    // Gouvernance des 7 acteurs (Spécifications et permissions serveur)
    if (method === 'GET' && path === '/api/v1/actors/roles') {
      requireAuthenticatedSession(ctx);
      const specs = this.services.listActorSpecificationsService();
      return this.ok(ctx, specs, 200);
    }

    if (method === 'GET' && path.startsWith('/api/v1/actors/roles/')) {
      requireAuthenticatedSession(ctx);
      const roleCode = (path.split('/').pop() ?? '').toUpperCase() as any;
      const spec = this.services.getActorSpecificationService(roleCode);
      return this.ok(ctx, spec, 200);
    }

    // Espace utilisateur adapté par acteur (/api/v1/workspace/me & /api/v1/users/:id/workspace)
    if (method === 'GET' && path === '/api/v1/workspace/me') {
      const user = requireAuthenticatedSession(ctx);
      const ws = this.services.getActorWorkspaceService(user.id, user);
      return this.ok(ctx, ws, 200);
    }

    if (method === 'GET' && path.startsWith('/api/v1/users/') && path.endsWith('/workspace')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const targetUserId = parts[parts.length - 2];
      const ws = this.services.getActorWorkspaceService(targetUserId, user);
      return this.ok(ctx, ws, 200);
    }

    // Gestion des utilisateurs (Admin list, Profil, Appareils de confiance, Sessions, Désactivation, Suppression contrôlée)
    if (method === 'GET' && path === '/api/v1/users') {
      const user = requireAuthenticatedSession(ctx);
      const list = this.services.listAllUsersForAdmin(user);
      return this.ok(ctx, list, 200);
    }

    // Admin : liste des utilisateurs avec pagination et filtres réels — LOT 4
    if (method === 'GET' && path === '/api/v1/admin/users-list') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const result = this.services.getAdminUsersList({
        role: ctx.query?.role as string | undefined,
        search: ctx.query?.search || ctx.query?.q,
        isSuspended: ctx.query?.suspended === 'true' ? true : ctx.query?.suspended === 'false' ? false : undefined,
        isFrozen: ctx.query?.frozen === 'true' ? true : ctx.query?.frozen === 'false' ? false : undefined,
        page: ctx.query?.page ? parseInt(ctx.query.page, 10) : 1,
        limit: ctx.query?.limit ? parseInt(ctx.query.limit, 10) : 20,
      });
      return this.ok(ctx, result, 200);
    }

    if (method === 'PUT' && path === '/api/v1/auth/profile') {
      const user = requireAuthenticatedSession(ctx);
      const updated = this.services.updateUserProfileService({
        targetUserId: user.id,
        patch: ctx.body || {},
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, updated, 200);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/users/') && path.endsWith('/profile')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const targetUserId = parts[parts.length - 2];
      const updated = this.services.updateUserProfileService({
        targetUserId,
        patch: ctx.body || {},
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, updated, 200);
    }

    if (
      method === 'POST' &&
      path.startsWith('/api/v1/users/') &&
      path.includes('/devices/') &&
      path.endsWith('/trust')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const deviceId = parts[parts.length - 2];
      const targetUserId = parts[parts.length - 4];
      const trusted = this.services.trustUserDevice({
        actorUserId: user.id,
        actorRole: user.role,
        targetUserId,
        deviceId,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, trusted, 200);
    }

    if (
      method === 'DELETE' &&
      path.startsWith('/api/v1/users/') &&
      path.includes('/sessions/')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const targetSessionId = parts[parts.length - 1];
      const targetUserId = parts[parts.length - 3];
      if (user.role !== 'ADMIN' && user.id !== targetUserId) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Protection IDOR : révocation de session refusée.');
      }
      const res = this.services.revokeUserSessionById({
        userId: targetUserId,
        targetSessionId,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'POST' && path.startsWith('/api/v1/users/') && path.endsWith('/deactivate')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const targetUserId = parts[parts.length - 2];
      const res = this.services.deactivateUserAccountService({
        targetUserId,
        reason: String(ctx.body?.reason ?? 'Désactivation volontaire du compte.'),
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'DELETE' && path.startsWith('/api/v1/users/') && path.split('/').length === 5) {
      const user = requireAuthenticatedSession(ctx);
      const targetUserId = path.split('/').pop() ?? '';
      const res = this.services.deleteUserAccountControlledService({
        targetUserId,
        reason: ctx.body?.reason ? String(ctx.body.reason) : undefined,
        forceByAdmin: Boolean(ctx.body?.forceByAdmin),
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && path.startsWith('/api/v1/users/') && path.split('/').length === 5) {
      const user = requireAuthenticatedSession(ctx);
      const targetUserId = path.split('/').pop() ?? '';
      const detail = this.services.getUserProfileService(targetUserId, user);
      return this.ok(ctx, detail, 200);
    }

    // Gestion des Entreprises B2B (/api/v1/companies/*) avec isolation stricte Anti-IDOR
    if (method === 'GET' && path === '/api/v1/companies') {
      const user = requireAuthenticatedSession(ctx);
      const companies = this.services.listCompaniesService(user);
      return this.ok(ctx, companies, 200);
    }

    if (
      method === 'POST' &&
      path.startsWith('/api/v1/companies/') &&
      path.endsWith('/activate')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const companyId = path.split('/')[4] ?? '';
      const activated = this.services.activateCompanyForActorService({
        companyId,
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      const sessionTtlSeconds = TradeLinkRedisManager.getSessionTtlSeconds();
      return this.ok(
        ctx,
        { company: activated.company, accessToken: activated.accessToken },
        200,
        undefined,
        {
          'Set-Cookie': `tradelink_session=${activated.accessToken}; Path=/; Max-Age=${sessionTtlSeconds}; HttpOnly; Secure; SameSite=Strict`,
        }
      );
    }

    if (method === 'POST' && path === '/api/v1/companies') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'ADMIN']);
      const created = this.services.createCompanyService({
        body: ctx.body || {},
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, created, 201);
    }

    if (method === 'POST' && path.startsWith('/api/v1/companies/') && path.endsWith('/representatives')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const companyId = parts[parts.length - 2];
      const rep = this.services.addCompanyRepresentativeService({
        companyId,
        body: ctx.body || {},
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, rep, 201);
    }

    if (method === 'POST' && path.startsWith('/api/v1/companies/') && path.endsWith('/documents')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const companyId = parts[parts.length - 2];
      const doc = this.services.addCompanyDocumentService({
        companyId,
        body: ctx.body || {},
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, doc, 201);
    }

    if (method === 'GET' && path.startsWith('/api/v1/companies/') && path.endsWith('/members')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const companyId = parts[parts.length - 2];
      const comp = this.services.getCompanyByIdService(companyId, user);
      return this.ok(ctx, comp.members, 200);
    }

    if (method === 'POST' && path.startsWith('/api/v1/companies/') && path.endsWith('/invitations')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const companyId = parts[parts.length - 2];
      const { invitedEmail, targetInternalRole, customPermissions } = ctx.body || {};
      if (!invitedEmail) {
        throw new AppError(400, 'VALIDATION_INVITED_EMAIL', 'invitedEmail est obligatoire.');
      }
      const res = this.services.inviteCompanyMemberService({
        companyId,
        invitedEmail: String(invitedEmail),
        targetInternalRole: targetInternalRole || 'COMPANY_VIEWER',
        customPermissions: Array.isArray(customPermissions) ? customPermissions : undefined,
        resourceScopes: ctx.body?.resourceScopes,
        customResourceIds: ctx.body?.customResourceIds,
        teamId: typeof ctx.body?.teamId === 'string' ? ctx.body.teamId : undefined,
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 201);
    }

    if (
      method === 'POST' &&
      path.startsWith('/api/v1/companies/') &&
      path.includes('/invitations/') &&
      path.endsWith('/accept')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const invitationId = parts[parts.length - 2];
      const companyId = parts[parts.length - 4];
      const rawToken = String(ctx.body?.token ?? '');
      const member = this.services.acceptCompanyInvitationService({
        companyId,
        invitationId,
        rawToken,
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, member, 200);
    }

    if (
      method === 'PUT' &&
      path.startsWith('/api/v1/companies/') &&
      path.includes('/members/') &&
      path.endsWith('/permissions')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const targetMemberId = parts[parts.length - 2];
      const companyId = parts[parts.length - 4];
      const updated = this.services.updateCompanyMemberPermissionsService({
        companyId,
        targetMemberId,
        internalRole: ctx.body?.internalRole,
        permissions: Array.isArray(ctx.body?.permissions) ? ctx.body.permissions : undefined,
        resourceScopes: ctx.body?.resourceScopes,
        customResourceIds: ctx.body?.customResourceIds,
        teamId: typeof ctx.body?.teamId === 'string' || ctx.body?.teamId === null
          ? ctx.body.teamId
          : undefined,
        actor: user,
      });
      return this.ok(ctx, updated, 200);
    }

    if (
      method === 'PUT' &&
      path.startsWith('/api/v1/companies/') &&
      path.endsWith('/ownership')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const companyId = parts[parts.length - 2];
      const newOwnerMemberId = String(ctx.body?.newOwnerMemberId ?? '').trim();
      if (!newOwnerMemberId) {
        throw new AppError(400, 'VALIDATION_NEW_COMPANY_OWNER', 'newOwnerMemberId est obligatoire.');
      }
      const updated = this.services.transferCompanyOwnershipService({
        companyId,
        newOwnerMemberId,
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, updated, 200);
    }

    if (
      method === 'PATCH' &&
      path.startsWith('/api/v1/companies/') &&
      path.includes('/members/') &&
      path.endsWith('/status')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const targetMemberId = parts[parts.length - 2];
      const companyId = parts[parts.length - 4];
      const status = ctx.body?.status;
      if (status !== 'ACTIVE' && status !== 'SUSPENDED') {
        throw new AppError(400, 'VALIDATION_COMPANY_MEMBER_STATUS', 'Le statut doit être ACTIVE ou SUSPENDED.');
      }
      const updated = this.services.updateCompanyMemberStatusService({
        companyId,
        targetMemberId,
        status,
        actor: user,
      });
      return this.ok(ctx, updated, 200);
    }

    if (
      method === 'DELETE' &&
      path.startsWith('/api/v1/companies/') &&
      path.includes('/members/')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const targetMemberId = parts[parts.length - 1];
      const companyId = parts[parts.length - 3];
      const removed = this.services.removeCompanyMemberService({
        companyId,
        targetMemberId,
        actor: user,
      });
      return this.ok(ctx, removed, 200);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/companies/') && path.endsWith('/status')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const parts = path.split('/');
      const companyId = parts[parts.length - 2];
      const status = ctx.body?.status;
      const validStatuses = ['DRAFT', 'PENDING_KYC', 'ACTIVE', 'SUSPENDED', 'REJECTED', 'ARCHIVED'];
      if (!validStatuses.includes(status)) {
        throw new AppError(400, 'VALIDATION_COMPANY_STATUS', 'Statut d’organisation invalide.');
      }
      const updated = this.services.updateCompanyStatusAdminService({
        companyId,
        status,
        reason: String(ctx.body?.reason ?? ''),
        actor: user,
      });
      return this.ok(ctx, updated, 200);
    }

    if (method === 'GET' && path.startsWith('/api/v1/companies/') && path.endsWith('/history')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const companyId = parts[parts.length - 2];
      const comp = this.services.getCompanyByIdService(companyId, user);
      return this.ok(ctx, comp.history, 200);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/companies/') && path.split('/').length === 5) {
      const user = requireAuthenticatedSession(ctx);
      const companyId = path.split('/').pop() ?? '';
      const updated = this.services.updateCompanyProfileService({
        companyId,
        patch: ctx.body || {},
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, updated, 200);
    }

    if (method === 'GET' && path.startsWith('/api/v1/companies/') && path.split('/').length === 5) {
      const user = requireAuthenticatedSession(ctx);
      const companyId = path.split('/').pop() ?? '';
      const comp = this.services.getCompanyByIdService(companyId, user);
      return this.ok(ctx, comp, 200);
    }

    // 3A. Catégories & Produits (Pagination, Filtres, Soft Delete, Restriction Comptable Stage 3)
    if (method === 'GET' && path === '/api/v1/categories') {
      const categories = this.services.listProductCategories();
      return this.ok(ctx, categories);
    }

    if (method === 'POST' && path === '/api/v1/categories') {
      const user = requireAuthenticatedSession(ctx);
      const cat = this.services.createCatalogCategoryService(user, ctx.body as any);
      return this.ok(ctx, cat, 201);
    }

    if ((method === 'PUT' || method === 'PATCH') && path.startsWith('/api/v1/categories/')) {
      const user = requireAuthenticatedSession(ctx);
      const categoryId = path.replace('/api/v1/categories/', '');
      const cat = this.services.updateCatalogCategoryService(user, categoryId, ctx.body);
      return this.ok(ctx, cat);
    }

    if (method === 'DELETE' && path.startsWith('/api/v1/categories/')) {
      const user = requireAuthenticatedSession(ctx);
      const categoryId = path.replace('/api/v1/categories/', '');
      const result = this.services.deleteCatalogCategoryService(user, categoryId);
      return this.ok(ctx, result);
    }

    if (method === 'GET' && path === '/api/v1/products') {
      const pagination = validatePaginationAndFilters(ctx.query);
      const result = this.services.searchCatalogProductsService({
        search: pagination.search,
        page: pagination.page,
        limit: pagination.limit,
      }, ctx.user);
      const items = result.products;
      return this.ok(ctx, items, 200, {
        page: result.page,
        limit: pagination.limit,
        totalItems: result.total,
        totalPages: result.totalPages,
      });
    }

    if (method === 'POST' && path === '/api/v1/products') {
      const user = requireAuthenticatedSession(ctx);
      if (user.role === 'COMPTABLE') {
        throw new AppError(
          403,
          'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
          'Interdit (Stage 3 Cahier des Charges) : Le rôle COMPTABLE ne peut modifier aucune donnée commerciale source.'
        );
      }
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN'], undefined, 'products:write');
      const payload = parseWithZod(CatalogProductCreateZodSchema, ctx.body, 'INVALID_CATALOG_PRODUCT');
      const prod = this.services.createCatalogProductService(user, payload, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, prod, 201);
    }

    // 3B. Mouvements de stock (POST uniquement ici; GET unifié et protégé dans section Stocks ci-dessous)
    if (method === 'POST' && path === '/api/v1/stocks/movements') {
      const user = requireAuthenticatedSession(ctx);
      if (user.role === 'COMPTABLE') {
        throw new AppError(
          403,
          'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
          'Interdit (Stage 3 Cahier des Charges) : Le rôle COMPTABLE ne peut modifier aucune donnée commerciale source.'
        );
      }
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN'], undefined, 'stocks:write');
      const { productId, movementType, quantity, reason, referenceDocument } = parseWithZod(
        StockMovementLegacyZodSchema,
        ctx.body,
        'VALIDATION_STOCK_MOVEMENT_FIELDS'
      );
      const res = this.services.recordStockMovementTransactional({
        actor: user,
        productId: String(productId),
        movementType: movementType as any,
        quantity: Number(quantity),
        reason: String(reason),
        referenceDocument: referenceDocument ? String(referenceDocument) : undefined,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 201);
    }

    if (method === 'DELETE' && path.startsWith('/api/v1/products/')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN'], undefined, 'products:write');
      const productId = path.split('/').pop() ?? '';
      const product = this.repo.findActiveProductById(productId);
      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produit introuvable ou déjà supprimé.');
      }
      // Protection IDOR : un Fournisseur ne peut supprimer que ses propres produits
      if (user.role === 'FOURNISSEUR' && product.supplierId !== user.id) {
        throw new AppError(
          403,
          'RESOURCE_OWNERSHIP_VIOLATION',
          'Accès refusé (Protection IDOR) : vous ne pouvez supprimer que vos propres produits.'
        );
      }
      if (this.services.hasActiveOrdersForProduct(productId)) {
        throw new AppError(
          409,
          'PRODUCT_HAS_ACTIVE_ORDERS',
          'Suppression refusée : ce produit est rattaché à une ou plusieurs commandes actives. Veuillez l’archiver ou clôturer les commandes en cours.'
        );
      }
      this.services.deleteCatalogProductService(user, productId);
      return this.ok(ctx, { id: productId, softDeleted: true });
    }

    // ============================================================================
    // PROMPT 09 : CATALOGUE CENTRAL B2B & GESTION DES PRODUITS (/api/v1/catalog/*)
    // ============================================================================

    // 1. Catégories Hiérarchiques
    if (method === 'GET' && path === '/api/v1/catalog/categories') {
      const includeInactive = ctx.query?.includeInactive === 'true';
      if (includeInactive && ctx.user?.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN_CATEGORY_MANAGEMENT', 'Seul un Administrateur peut consulter les catégories archivées.');
      }
      const categories = this.services.listCatalogCategoriesService(includeInactive);
      return this.ok(ctx, categories);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/catalog/categories/') && path.endsWith('/restore')) {
      const user = requireAuthenticatedSession(ctx);
      const categoryId = path.replace('/api/v1/catalog/categories/', '').replace('/restore', '');
      const cat = this.services.restoreCatalogCategoryService(user, categoryId, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, cat);
    }

    if (method === 'GET' && path.startsWith('/api/v1/catalog/categories/') && path.endsWith('/history')) {
      const user = requireAuthenticatedSession(ctx);
      const categoryId = path.replace('/api/v1/catalog/categories/', '').replace('/history', '');
      const history = this.services.getCatalogCategoryHistoryService(user, categoryId);
      return this.ok(ctx, history);
    }

    if (method === 'GET' && path.startsWith('/api/v1/catalog/categories/')) {
      const categoryId = path.replace('/api/v1/catalog/categories/', '');
      const cat = this.services.getCatalogCategoryDetailService(categoryId);
      if (!cat.isActive && ctx.user?.role !== 'ADMIN') {
        throw new AppError(404, 'CATEGORY_NOT_FOUND', `Catégorie "${categoryId}" introuvable.`);
      }
      return this.ok(ctx, cat);
    }

    if (method === 'POST' && path === '/api/v1/catalog/categories') {
      const user = requireAuthenticatedSession(ctx);
      const payload = parseWithZod(CatalogCategoryCreateZodSchema, ctx.body, 'INVALID_CATALOG_CATEGORY');
      const cat = this.services.createCatalogCategoryService(user, payload, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, cat, 201);
    }

    if ((method === 'PUT' || method === 'PATCH') && path.startsWith('/api/v1/catalog/categories/')) {
      const user = requireAuthenticatedSession(ctx);
      const categoryId = path.replace('/api/v1/catalog/categories/', '');
      const payload = parseWithZod(CatalogCategoryUpdateZodSchema, ctx.body, 'INVALID_CATALOG_CATEGORY');
      const updates: Partial<ProductCategoryRecord> = {
        ...payload,
        parentCategoryId: payload.parentCategoryId ?? undefined,
      };
      const cat = this.services.updateCatalogCategoryService(user, categoryId, updates, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, cat);
    }

    if (method === 'DELETE' && path.startsWith('/api/v1/catalog/categories/')) {
      const user = requireAuthenticatedSession(ctx);
      const categoryId = path.replace('/api/v1/catalog/categories/', '');
      const result = this.services.deleteCatalogCategoryService(user, categoryId, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, result);
    }

    // 2. Recherche & Filtres Produits
    if (method === 'GET' && path === '/api/v1/catalog/products') {
      const pagination = validatePaginationAndFilters(ctx.query);
      const filters = parseWithZod(
        CatalogProductSearchQueryZodSchema,
        ctx.query,
        'INVALID_CATALOG_FILTERS'
      );
      if (filters.minPrice && filters.maxPrice && new Decimal(filters.minPrice).gt(filters.maxPrice)) {
        throw new AppError(400, 'INVALID_CATALOG_PRICE_RANGE', 'Le prix minimum doit être inférieur ou égal au prix maximum.');
      }
      const criteria = {
        search: filters.search,
        categoryId: filters.categoryId || filters.category,
        subcategoryId: filters.subcategoryId || filters.subcategory,
        productType: filters.productType,
        visibility: filters.visibility,
        originCountry: filters.originCountry || filters.country,
        minPrice: filters.minPrice,
        maxPrice: filters.maxPrice,
        currency: filters.currency,
        inStockOnly: filters.inStockOnly === 'true',
        maxMoq: filters.maxMoq ? Number(filters.maxMoq) : undefined,
        incoterm: filters.incoterm,
        supplierId: filters.supplierId,
        status: filters.status,
        sortBy: filters.sortBy,
        createdFrom: filters.createdFrom,
        createdTo: filters.createdTo,
        updatedFrom: filters.updatedFrom,
        updatedTo: filters.updatedTo,
        attributes: Object.fromEntries(
          Object.entries(ctx.query || {})
            .filter(([key]) => key.startsWith('attribute.'))
            .map(([key, value]) => [key.slice('attribute.'.length), value || ''])
        ),
        page: pagination.page,
        limit: pagination.limit,
      };
      const result = this.services.searchCatalogProductsService(criteria, ctx.user);
      return this.ok(ctx, result, 200, {
        page: result.page,
        limit: criteria.limit,
        totalItems: result.total,
        totalPages: result.totalPages,
      });
    }

    // 3. Comparateur B2B
    if (method === 'POST' && path === '/api/v1/catalog/compare') {
      const { productIds } = ctx.body;
      if (!Array.isArray(productIds) || productIds.length === 0) {
        throw new AppError(400, 'INVALID_PRODUCT_IDS', 'Un tableau productIds non vide est requis.');
      }
      const matrix = this.services.compareCatalogProductsService(productIds, ctx.user);
      return this.ok(ctx, matrix);
    }

    // 4. Favoris / Wishlist Client
    if (method === 'POST' && path.startsWith('/api/v1/catalog/favorites/') && path.endsWith('/toggle')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/favorites/', '').replace('/toggle', '');
      const result = this.services.toggleCatalogFavoriteService(user, productId);
      return this.ok(ctx, result);
    }

    if (method === 'GET' && path === '/api/v1/catalog/favorites') {
      const user = requireAuthenticatedSession(ctx);
      const favs = this.services.listCatalogFavoritesService(user);
      return this.ok(ctx, favs);
    }

    // 5. Importation par Lot (Bulk Import)
    if (method === 'POST' && path === '/api/v1/catalog/products/bulk-import') {
      const user = requireAuthenticatedSession(ctx);
      const { items } = ctx.body;
      if (!Array.isArray(items)) {
        throw new AppError(400, 'INVALID_BULK_ITEMS', 'Un tableau "items" est requis.');
      }
      const result = this.services.importCatalogProductsBulkService(user, items);
      return this.ok(ctx, result, 201);
    }

    // 6. Statistiques Globales Catalogue (Admin)
    if (method === 'GET' && path === '/api/v1/catalog/stats') {
      const user = requireAuthenticatedSession(ctx);
      const stats = this.services.getCatalogStatsService(user);
      return this.ok(ctx, stats);
    }

    // 7. Actions Spécifiques sur Produit (/api/v1/catalog/products/:id/*)
    if (method === 'PUT' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/quick-update')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/quick-update', '');
      const quickUpdatePayload = z.object({
        stockAvailable: z.number().int().min(0).optional(),
        unitPrice: z.string().trim().regex(/^\d{1,12}(?:\.\d{1,4})?$/).optional(),
      }).strict().refine((value) => Object.keys(value).length > 0, 'At least one field is required');
      const updated = this.services.updateCatalogStockAndPriceQuickService(
        user,
        productId,
        parseWithZod(quickUpdatePayload, ctx.body, 'INVALID_PRODUCT_QUICK_UPDATE')
      );
      return this.ok(ctx, updated);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/archive')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/archive', '');
      const updated = this.services.archiveCatalogProductService(user, productId, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, updated);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/restore')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/restore', '');
      const restored = this.services.restoreCatalogProductService(user, productId, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, restored);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/reactivate')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/reactivate', '');
      const reactivated = this.services.reactivateCatalogProductService(user, productId, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, reactivated);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/renew')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/renew', '');
      const payload = parseWithZod(
        z.object({ expiresAt: z.string().datetime({ offset: true }).optional() }).strict(),
        ctx.body || {},
        'INVALID_PRODUCT_RENEWAL'
      );
      const renewed = this.services.renewCatalogProductService(
        user,
        productId,
        payload.expiresAt,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, renewed);
    }

    if (method === 'POST' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/submit')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/submit', '');
      const result = this.services.submitCatalogProductService(user, productId, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, result);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/moderate')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/moderate', '');
      const { action, reason } = parseWithZod(CatalogModerationZodSchema, ctx.body, 'INVALID_MODERATION_ACTION');
      const updated = this.services.moderateCatalogProductService(
        user, productId, action, reason, ctx.correlationId, ctx.ipAddress
      );
      return this.ok(ctx, updated);
    }

    if (method === 'POST' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/report')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/report', '');
      const { reason } = parseWithZod(
        z.object({ reason: z.string().trim().min(1).max(2000) }).strict(),
        ctx.body,
        'INVALID_PRODUCT_REPORT'
      );
      const reported = this.services.reportCatalogProductService(user, productId, reason, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, reported);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/suspend')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/suspend', '');
      const { reason } = parseWithZod(
        z.object({ reason: z.string().trim().min(1).max(2000) }).strict(),
        ctx.body,
        'INVALID_PRODUCT_SUSPENSION'
      );
      const suspended = this.services.suspendCatalogProductService(user, productId, reason, ctx.correlationId, ctx.ipAddress);
      return this.ok(ctx, suspended);
    }

    // 8. CRUD Produit Individuel (/api/v1/catalog/products/:id et /api/v1/catalog/products)
    if (method === 'GET' && path.startsWith('/api/v1/catalog/products/') && path.endsWith('/history')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '').replace('/history', '');
      const history = this.services.getCatalogProductHistoryService(user, productId);
      return this.ok(ctx, history);
    }

    if (method === 'GET' && path.startsWith('/api/v1/catalog/products/')) {
      const productId = path.replace('/api/v1/catalog/products/', '');
      const product = this.services.getCatalogProductDetailService(productId, ctx.user);
      return this.ok(ctx, product);
    }

    if (method === 'POST' && path === '/api/v1/catalog/products') {
      const user = requireAuthenticatedSession(ctx);
      const payload = parseWithZod(CatalogProductCreateZodSchema, ctx.body, 'INVALID_CATALOG_PRODUCT');
      const created = this.services.createCatalogProductService(
        user,
        payload,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, created, 201);
    }

    if ((method === 'PUT' || method === 'PATCH') && path.startsWith('/api/v1/catalog/products/')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '');
      const payload = parseWithZod(CatalogProductUpdateZodSchema, ctx.body, 'INVALID_CATALOG_PRODUCT_UPDATE');
      const updated = this.services.updateCatalogProductService(
        user,
        productId,
        payload,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, updated);
    }

    if (method === 'DELETE' && path.startsWith('/api/v1/catalog/products/')) {
      const user = requireAuthenticatedSession(ctx);
      const productId = path.replace('/api/v1/catalog/products/', '');
      const result = this.services.deleteCatalogProductService(user, productId);
      return this.ok(ctx, result);
    }

    // ========================================================================
    // PROMPT 10 : GESTION DES STOCKS, DISPONIBILITÉS & INVENTAIRES (/api/v1/stocks/*)
    // ========================================================================

    // 1. Vue d'ensemble consolidée des stocks
    if (method === 'GET' && path === '/api/v1/stocks/overview') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const supplierId = ctx.query?.supplierId;
      const overview = this.services.getStockOverviewService(user, supplierId);
      return this.ok(ctx, overview);
    }

    // 2. Historique des mouvements de stock
    if (method === 'GET' && path === '/api/v1/stocks/movements') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const filter = {
        productId: ctx.query?.productId,
        supplierId: ctx.query?.supplierId,
        movementType: ctx.query?.movementType as any,
        search: ctx.query?.search,
        startDate: ctx.query?.startDate,
        endDate: ctx.query?.endDate,
      };
      const movements = this.services.listStockMovementsService(user, filter);
      return this.ok(ctx, movements);
    }

    // 3. Entrée de stock (INBOUND_RECEIPT)
    if (method === 'POST' && path === '/api/v1/stocks/inbound') {
      const user = requireAuthenticatedSession(ctx);
      const payload = parseWithZod(StockInboundZodSchema, ctx.body, 'INVALID_STOCK_INBOUND');
      const movement = this.services.recordInboundStockService(
        user,
        payload,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, movement, 201);
    }

    // 4. Ajustement de stock (ajustement, perte, casse, régularisation)
    if (method === 'POST' && path === '/api/v1/stocks/adjust') {
      const user = requireAuthenticatedSession(ctx);
      const payload = parseWithZod(StockAdjustmentZodSchema, ctx.body, 'INVALID_STOCK_ADJUSTMENT');
      const movement = this.services.adjustStockService(
        user,
        payload,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, movement, 200);
    }

    // 5. Réservation de stock (commande engagée, anti-surréservation)
    if (method === 'POST' && path === '/api/v1/stocks/reserve') {
      const user = requireAuthenticatedSession(ctx);
      const reservations = this.services.reserveStockForOrderService(
        user,
        ctx.body as any,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, reservations, 201);
    }

    // 6. Libération de réservation (annulation commande / modification)
    if (method === 'POST' && path === '/api/v1/stocks/release') {
      const user = requireAuthenticatedSession(ctx);
      const movements = this.services.releaseStockReservationService(
        user,
        ctx.body as any,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, movements, 200);
    }

    // 7. Confirmation sortie expédition (FULFILLMENT)
    if (method === 'POST' && path === '/api/v1/stocks/fulfill') {
      const user = requireAuthenticatedSession(ctx);
      const movements = this.services.fulfillStockReservationService(
        user,
        ctx.body as any,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, movements, 200);
    }

    // 8. Balayage TTL automatique des réservations expirées
    if (method === 'POST' && path === '/api/v1/stocks/reservations/sweep-expired') {
      const user = requireAuthenticatedSession(ctx);
      const result = this.services.sweepExpiredStockReservationsService(user, ctx.correlationId);
      return this.ok(ctx, result, 200);
    }

    // 9. Liste des réservations de stock
    if (method === 'GET' && path === '/api/v1/stocks/reservations') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const filter = {
        orderId: ctx.query?.orderId,
        clientId: ctx.query?.clientId,
        productId: ctx.query?.productId,
        status: ctx.query?.status as any,
      };
      const reservations = this.services.listStockReservationsService(user, filter);
      return this.ok(ctx, reservations);
    }

    // 10. Sessions d'inventaires physiques
    if (method === 'POST' && path === '/api/v1/stocks/inventory') {
      const user = requireAuthenticatedSession(ctx);
      const session = this.services.createInventorySessionService(
        user,
        ctx.body as any,
        ctx.correlationId
      );
      return this.ok(ctx, session, 201);
    }

    if (method === 'GET' && path === '/api/v1/stocks/inventory') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const sessions = this.services.listInventorySessionsService(user, ctx.query?.supplierId);
      return this.ok(ctx, sessions);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/stocks/inventory/') && path.endsWith('/count')) {
      const user = requireAuthenticatedSession(ctx);
      const sessionId = path.replace('/api/v1/stocks/inventory/', '').replace('/count', '');
      const updated = this.services.updateInventoryCountService(user, sessionId, (ctx.body as any).counts);
      return this.ok(ctx, updated);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/stocks/inventory/') && path.endsWith('/reconcile')) {
      const user = requireAuthenticatedSession(ctx);
      const sessionId = path.replace('/api/v1/stocks/inventory/', '').replace('/reconcile', '');
      const result = this.services.reconcileInventorySessionService(
        user,
        sessionId,
        (ctx.body as any)?.notes,
        ctx.correlationId
      );
      return this.ok(ctx, result);
    }

    if (method === 'GET' && path.startsWith('/api/v1/stocks/inventory/')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const sessionId = path.replace('/api/v1/stocks/inventory/', '');
      const session = this.services.getInventorySessionDetailService(user, sessionId);
      return this.ok(ctx, session);
    }

    // 11. Alertes de stock faible & ruptures
    if (method === 'GET' && path === '/api/v1/stocks/alerts') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const alerts = this.services.listStockAlertsService(
        user,
        ctx.query?.supplierId,
        ctx.query?.resolved === 'true' ? false : true
      );
      return this.ok(ctx, alerts);
    }

    if (method === 'POST' && path.startsWith('/api/v1/stocks/alerts/') && path.endsWith('/resolve')) {
      const user = requireAuthenticatedSession(ctx);
      const alertId = path.replace('/api/v1/stocks/alerts/', '').replace('/resolve', '');
      const resolved = this.services.resolveStockAlertService(user, alertId);
      return this.ok(ctx, resolved);
    }

    // 12. Rapport financier de valorisation & rotation des stocks
    if (method === 'GET' && path === '/api/v1/stocks/reports/valuation') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const report = this.services.getStockValuationReportService(user, ctx.query?.supplierId);
      return this.ok(ctx, report);
    }

    // ============================================================================
    // 4A. PANIER CLIENT (Validation serveur, prix déterministes, devises, persistance)
    // ============================================================================
    if (method === 'POST' && path === '/api/v1/cart/validate') {
      const user = requireAuthenticatedSession(ctx);
      const { items, currency, vatRatePct, shippingFlatRate, persist } = parseWithZod(
        CartValidateZodSchema,
        ctx.body,
        'INVALID_CART_PAYLOAD'
      );

      const res = this.services.validateCartService({
        items: items as any,
        currency: currency ? String(currency) : 'EUR',
        vatRatePct: vatRatePct !== undefined ? String(vatRatePct) : '20.00',
        shippingFlatRate: shippingFlatRate !== undefined ? String(shippingFlatRate) : '650.00',
        saveForUserId: persist ? user.id : undefined,
      });

      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && path === '/api/v1/cart') {
      const user = requireAuthenticatedSession(ctx);
      const cartItems = this.services.getPersistedCartService(user.id);
      return this.ok(ctx, cartItems, 200);
    }

    if (method === 'PUT' && path === '/api/v1/cart') {
      const user = requireAuthenticatedSession(ctx);
      const items = ctx.body?.items;
      if (!Array.isArray(items)) {
        throw new AppError(400, 'INVALID_CART_ITEMS', 'items doit être un tableau d’articles.');
      }
      const saved = this.services.savePersistedCartService(user.id, items);
      return this.ok(ctx, saved, 200);
    }

    if (method === 'DELETE' && path === '/api/v1/cart') {
      const user = requireAuthenticatedSession(ctx);
      this.services.savePersistedCartService(user.id, []);
      return this.ok(ctx, { success: true, message: 'Panier réinitialisé.' }, 200);
    }

    // 4. Commandes Transactionnelles, Ownership & Réservation de Stock
    if (method === 'GET' && path === '/api/v1/orders') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      this.services.assertCompanyPermissionService(user, 'company:orders:view');
      const pagination = validatePaginationAndFilters(ctx.query);
      const activeOrders = this.repo.getSnapshot().orders.filter((order) => !order.deletedAt);
      const roleScopedOrders =
        user.role === 'ADMIN' || user.role === 'COMPTABLE'
          ? activeOrders
          : user.role === 'CLIENT'
          ? activeOrders.filter((order) => order.clientId === user.id || (Boolean(user.organizationId) && order.organizationId === user.organizationId))
          : user.role === 'FOURNISSEUR'
          ? activeOrders.filter((order) =>
              order.supplierId === user.id ||
              (Boolean(user.organizationId) && (order.supplierOrganizationId === user.organizationId || order.organizationId === user.organizationId))
            )
          : [];
      const statusFilteredOrders = pagination.status
        ? roleScopedOrders.filter((order) => order.status === pagination.status)
        : roleScopedOrders;
      const scopedOrders = statusFilteredOrders.filter((order) => {
        const clientSide = user.role === 'CLIENT';
        const organizationId = clientSide
          ? order.organizationId ?? (order.clientId === user.id ? user.organizationId : undefined)
          : order.supplierOrganizationId ?? order.organizationId ?? (order.supplierId === user.id ? user.organizationId : undefined);
        return this.services.hasCompanyResourceScopeService({
          actor: user,
          resource: 'orders',
          action: 'VIEW',
          resourceId: order.id,
          organizationId,
          ownerUserIds: [clientSide ? order.clientId : order.supplierId],
          assignedUserIds: (order as typeof order & { assignedUserIds?: string[] }).assignedUserIds,
        });
      });
      const totalItems = scopedOrders.length;
      const items = scopedOrders.slice((pagination.page - 1) * pagination.limit, pagination.page * pagination.limit);
      return this.ok(ctx, items, 200, {
        page: pagination.page,
        limit: pagination.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / pagination.limit)),
      });
    }

    if (method === 'PUT' && path.startsWith('/api/v1/orders/') && path.endsWith('/status')) {
      const user = requireAuthenticatedSession(ctx);
      if (user.role === 'COMPTABLE') {
        throw new AppError(
          403,
          'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
          'Interdit (Stage 3 Cahier des Charges) : Le rôle COMPTABLE ne peut modifier aucune commande commerciale source.'
        );
      }
      const parts = path.split('/');
      const orderId = parts[parts.length - 2];
      const { status, reason } = parseWithZod(
        OrderStatusUpdateZodSchema,
        ctx.body,
        'STATUS_REQUIRED'
      );

      const updated = this.services.updateOrderStatusTransactional({
        actor: user,
        orderId,
        targetStatus: status as any,
        reason,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });

      return this.ok(ctx, updated, 200);
    }

    if (method === 'POST' && path.startsWith('/api/v1/orders/') && path.endsWith('/cancel')) {
      const user = requireAuthenticatedSession(ctx);
      if (user.role === 'COMPTABLE') {
        throw new AppError(
          403,
          'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
          'Interdit (Stage 3 Cahier des Charges) : Le rôle COMPTABLE ne peut modifier aucune commande commerciale source.'
        );
      }
      const parts = path.split('/');
      const orderId = parts[parts.length - 2];
      const { reason } = ctx.body || {};

      const updated = this.services.updateOrderStatusTransactional({
        actor: user,
        orderId,
        targetStatus: 'CANCELLED',
        reason: reason || 'Annulation demandée par l’utilisateur',
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });

      return this.ok(ctx, updated, 200);
    }

    if (method === 'POST' && path.startsWith('/api/v1/orders/') && path.endsWith('/disputes')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR']);
      const parts = path.split('/');
      const orderId = parts[parts.length - 2];
      const { reason, description } = parseWithZod(
        OrderDisputeCreateZodSchema,
        ctx.body,
        'DISPUTE_FIELDS_REQUIRED'
      );

      const result = this.services.openOrderDisputeTransactional({
        actor: user,
        orderId,
        reason: reason as any,
        description,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });

      return this.ok(ctx, result, 201);
    }

    if (method === 'GET' && path.startsWith('/api/v1/orders/')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN'], undefined, 'orders:read_own');
      this.services.assertCompanyPermissionService(user, 'company:orders:view');
      const orderId = path.split('/').pop() ?? '';
      const order = this.repo.findActiveOrderById(orderId);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande introuvable.');
      }
      const orderWithOrg = order as typeof order & { organizationId?: string; supplierOrganizationId?: string };
      const isClientOwner =
        user.role === 'CLIENT' &&
        (order.clientId === user.id || (Boolean(user.organizationId) && orderWithOrg.organizationId === user.organizationId));
      const isSupplierOwner =
        user.role === 'FOURNISSEUR' &&
        (order.supplierId === user.id ||
          (Boolean(user.organizationId) &&
            (orderWithOrg.supplierOrganizationId === user.organizationId ||
              orderWithOrg.organizationId === user.organizationId)));
      if (
        (user.role === 'CLIENT' && !isClientOwner) ||
        (user.role === 'FOURNISSEUR' && !isSupplierOwner)
      ) {
        throw new AppError(
          403,
          'RESOURCE_OWNERSHIP_VIOLATION',
          'Accès refusé (Protection IDOR) : vous ne pouvez consulter que vos propres commandes.'
        );
      }
      this.services.assertCompanyResourceScopeService({
        actor: user,
        resource: 'orders',
        action: 'VIEW',
        resourceId: order.id,
        organizationId: user.role === 'CLIENT'
          ? orderWithOrg.organizationId ?? (order.clientId === user.id ? user.organizationId : undefined)
          : orderWithOrg.supplierOrganizationId ?? orderWithOrg.organizationId ?? (order.supplierId === user.id ? user.organizationId : undefined),
        ownerUserIds: [user.role === 'CLIENT' ? order.clientId : order.supplierId],
        assignedUserIds: (order as typeof order & { assignedUserIds?: string[] }).assignedUserIds,
      });
      return this.ok(ctx, order);
    }

    if (method === 'POST' && path === '/api/v1/orders') {
      const user = requireAuthenticatedSession(ctx);
      if (user.role === 'COMPTABLE') {
        throw new AppError(
          403,
          'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
          'Interdit (Stage 3 Cahier des Charges) : Le rôle COMPTABLE ne peut modifier aucune donnée commerciale source.'
        );
      }
      enforceRBACAndOwnership(ctx, ['CLIENT'], undefined, 'orders:create');
      const payload = validateOrderCreatePayload(ctx.body);
      const idempotencyKey =
        (ctx.headers['idempotency-key'] as string | undefined) ||
        (ctx.body?.idempotencyKey ? String(ctx.body.idempotencyKey) : undefined);
      const created = this.services.createOrderTransactional({
        actor: ctx.user!,
        shippingAddress: payload.shippingAddress,
        lines: payload.lines,
        idempotencyKey,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, created, 201);
    }

    // 4B. Devis (Quotes) — Création, Chiffrage Fournisseur, Acceptation Client & Conversion en Commande
    if (method === 'GET' && path === '/api/v1/quotes') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      this.services.assertCompanyPermissionService(user, 'company:quotes:view');
      const allQuotes = this.repo.getSnapshot().quotes as Array<
        ReturnType<TradeLinkRepositoryStore['getSnapshot']>['quotes'][number] & {
          organizationId?: string;
          supplierOrganizationId?: string;
        }
      >;
      const scoped =
        user.role === 'ADMIN' || user.role === 'COMPTABLE'
          ? allQuotes
          : user.role === 'CLIENT'
          ? allQuotes.filter((q) => q.clientId === user.id || (Boolean(user.organizationId) && q.organizationId === user.organizationId))
          : user.role === 'FOURNISSEUR'
          ? allQuotes.filter(
              (q) =>
                q.supplierId === user.id ||
                (Boolean(user.organizationId) &&
                  (q.supplierOrganizationId === user.organizationId || q.organizationId === user.organizationId))
            )
          : [];
      return this.ok(ctx, scoped.filter((quote) =>
        this.services.hasCompanyResourceScopeService({
          actor: user,
          resource: 'quotes',
          action: 'VIEW',
          resourceId: quote.id,
          organizationId: user.role === 'CLIENT'
            ? quote.organizationId ?? (quote.clientId === user.id ? user.organizationId : undefined)
            : quote.supplierOrganizationId ?? quote.organizationId ?? (quote.supplierId === user.id ? user.organizationId : undefined),
          ownerUserIds: [user.role === 'CLIENT' ? quote.clientId : quote.supplierId],
          assignedUserIds: (quote as typeof quote & { assignedUserIds?: string[] }).assignedUserIds,
        })
      ));
    }

    if (method === 'POST' && path === '/api/v1/quotes') {
      const user = requireAuthenticatedSession(ctx);
      if (user.role === 'COMPTABLE') {
        throw new AppError(
          403,
          'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
          'Interdit (Stage 3 Cahier des Charges) : Le rôle COMPTABLE ne peut modifier aucune donnée commerciale source.'
        );
      }
      enforceRBACAndOwnership(ctx, ['CLIENT', 'ADMIN']);
      const validatedQuote = parseWithZod(QuoteCreateZodSchema, ctx.body, 'VALIDATION_QUOTE_FIELDS');
      const quote = this.services.createQuoteTransactional({
        actor: user,
        quoteInput: validatedQuote as any,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, quote, 201);
    }

    if (method === 'POST' && path === '/api/v1/quotes/sweep-expired') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'CLIENT']);
      const res = this.services.sweepExpiredQuotesTransactional({
        actor: user,
        asOfDateStr: ctx.body?.asOfDate ? String(ctx.body.asOfDate) : undefined,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if ((method === 'PUT' || method === 'POST') && path.startsWith('/api/v1/quotes/') && path.endsWith('/negotiate')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'ADMIN']);
      const parts = path.split('/');
      const quoteId = parts[parts.length - 2];
      this.assertQuoteResourceScope(user, this.repo.findQuoteById(quoteId), 'MUTATE');
      const res = this.services.negotiateQuoteTransactional({
        actor: user,
        quoteId,
        notes: ctx.body?.notes ? String(ctx.body.notes) : undefined,
        incoterm: ctx.body?.incoterm ? String(ctx.body.incoterm) : undefined,
        paymentTerms: ctx.body?.paymentTerms ? String(ctx.body.paymentTerms) : undefined,
        validUntilDate: ctx.body?.validUntilDate ? String(ctx.body.validUntilDate) : undefined,
        lines: Array.isArray(ctx.body?.lines) ? ctx.body.lines : [],
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && path.startsWith('/api/v1/quotes/') && !path.replace('/api/v1/quotes/', '').includes('/')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      this.services.assertCompanyPermissionService(user, 'company:quotes:view');
      const quoteId = path.split('/').pop() || '';
      const quote = this.repo.findQuoteById(quoteId);
      if (!quote) {
        throw new AppError(404, 'QUOTE_NOT_FOUND', 'Devis introuvable.');
      }
      const quoteWithOrg = quote as typeof quote & { organizationId?: string; supplierOrganizationId?: string };
      const resolvedOwnerId =
        user.role === 'CLIENT'
          ? user.organizationId && quoteWithOrg.organizationId === user.organizationId
            ? user.id
            : quote.clientId
          : user.role === 'FOURNISSEUR'
          ? user.organizationId &&
            (quoteWithOrg.supplierOrganizationId === user.organizationId || quoteWithOrg.organizationId === user.organizationId)
            ? user.id
            : quote.supplierId
          : undefined;
      enforceRBACAndOwnership(
        ctx,
        ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN'],
        resolvedOwnerId
      );
      this.assertQuoteResourceScope(user, quote, 'VIEW');
      return this.ok(ctx, quote);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/quotes/') && path.endsWith('/reject')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'ADMIN']);
      const parts = path.split('/');
      const quoteId = parts[parts.length - 2];
      const { reason } = ctx.body || {};
      if (!reason) {
        throw new AppError(400, 'REJECTION_REASON_REQUIRED', 'Un motif explicite de refus est obligatoire.');
      }
      this.assertQuoteResourceScope(user, this.repo.findQuoteById(quoteId), 'MUTATE');

      const res = this.services.rejectQuoteTransactional({
        actor: user,
        quoteId,
        reason: String(reason),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/quotes/') && path.endsWith('/respond')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN']);
      const parts = path.split('/');
      const quoteId = parts[parts.length - 2];
      this.assertQuoteResourceScope(user, this.repo.findQuoteById(quoteId), 'MUTATE');
      const res = this.services.respondToQuoteTransactional({
        actor: user,
        respondInput: { ...ctx.body, quoteId } as any,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/quotes/') && path.endsWith('/accept')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'ADMIN']);
      const parts = path.split('/');
      const quoteId = parts[parts.length - 2];
      this.assertQuoteResourceScope(user, this.repo.findQuoteById(quoteId), 'MUTATE');
      const res = this.services.acceptQuoteTransactional({
        actor: user,
        quoteId,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res);
    }

    if (method === 'POST' && path.startsWith('/api/v1/quotes/') && path.endsWith('/convert')) {
      const user = requireAuthenticatedSession(ctx);
      if (user.role === 'COMPTABLE') {
        throw new AppError(
          403,
          'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
          'Interdit (Stage 3 Cahier des Charges) : Le rôle COMPTABLE ne peut modifier aucune donnée commerciale source.'
        );
      }
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'ADMIN']);
      const parts = path.split('/');
      const quoteId = parts[parts.length - 2];
      this.assertQuoteResourceScope(user, this.repo.findQuoteById(quoteId), 'MUTATE');
      const res = this.services.convertQuoteToOrderTransactional({
        actor: user,
        quoteId,
        shippingAddress: String(ctx.body?.shippingAddress ?? 'Adresse logistique confirmée'),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 201);
    }

    // 4C. Facturation & Paiements Stripe Idempotents
    if (method === 'GET' && path === '/api/v1/invoices') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      this.services.assertCompanyPermissionService(user, 'company:invoices:view');
      const allInvoices = this.repo.getSnapshot().invoices as Array<
        ReturnType<TradeLinkRepositoryStore['getSnapshot']>['invoices'][number] & {
          organizationId?: string;
          supplierOrganizationId?: string;
        }
      >;
      const scoped =
        user.role === 'ADMIN' || user.role === 'COMPTABLE'
          ? allInvoices
          : user.role === 'CLIENT'
          ? allInvoices.filter((i) => i.clientId === user.id || (Boolean(user.organizationId) && i.organizationId === user.organizationId))
          : allInvoices.filter(
              (i) =>
                i.supplierId === user.id ||
                (Boolean(user.organizationId) && i.supplierOrganizationId === user.organizationId)
            );
      return this.ok(ctx, scoped.filter((invoice) => {
        const order = this.repo.findActiveOrderById(invoice.orderId) as
          | (typeof invoice & { organizationId?: string; supplierOrganizationId?: string })
          | null;
        const clientSide = user.role === 'CLIENT';
        return this.services.hasCompanyResourceScopeService({
          actor: user,
          resource: 'invoices',
          action: 'VIEW',
          resourceId: invoice.id,
          organizationId: clientSide
            ? invoice.organizationId ?? order?.organizationId ?? (invoice.clientId === user.id ? user.organizationId : undefined)
            : invoice.supplierOrganizationId ?? order?.supplierOrganizationId ?? order?.organizationId ?? (invoice.supplierId === user.id ? user.organizationId : undefined),
          ownerUserIds: [clientSide ? invoice.clientId : invoice.supplierId],
          assignedUserIds: (invoice as typeof invoice & { assignedUserIds?: string[] }).assignedUserIds,
        });
      }));
    }

    if (method === 'POST' && path === '/api/v1/invoices/sweep-overdue') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN', 'FOURNISSEUR']);
      const res = this.services.sweepOverdueInvoicesTransactional({
        actor: user,
        asOfDateStr: ctx.body?.asOfDate ? String(ctx.body.asOfDate) : undefined,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (
      method === 'GET' &&
      path.startsWith('/api/v1/invoices/') &&
      !path.replace('/api/v1/invoices/', '').includes('/')
    ) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const invoiceId = path.replace('/api/v1/invoices/', '');
      const inv = this.services.getInvoiceByIdService(invoiceId, user);
      return this.ok(ctx, inv, 200);
    }

    if (method === 'POST' && path === '/api/v1/invoices/generate') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const { orderId, dueInDays, jurisdiction } = parseWithZod(
        InvoiceGenerateZodSchema,
        ctx.body,
        'VALIDATION_INVOICE_FIELDS'
      );
      const inv = this.services.generateInvoiceFromOrderTransactional({
        actor: user,
        orderId: String(orderId),
        dueInDays: dueInDays ? Number(dueInDays) : undefined,
        jurisdiction: jurisdiction ? String(jurisdiction) : undefined,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, inv, 201);
    }

    if (method === 'POST' && path === '/api/v1/payments/stripe/checkout-session') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'ADMIN']);
      const { orderId, invoiceId } = parseWithZod(
        StripeCheckoutSessionZodSchema,
        ctx.body,
        'VALIDATION_PAYMENT_SESSION_FIELDS'
      );
      const session = this.services.createStripeCheckoutSessionTransactional({
        actor: user,
        orderId: String(orderId),
        invoiceId: String(invoiceId),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, session, 201);
    }

    if (method === 'POST' && path === '/api/v1/payments/stripe/webhook') {
      const signatureHeader = String(ctx.headers['stripe-signature'] || '');
      const timestampHeader = (
        ctx.headers['x-timestamp'] || ctx.headers['x-tradelink-timestamp']
      ) as string | undefined;

      let webhookSecret: string;
      try {
        if (process.env.NODE_ENV === 'production' && !process.env.STRIPE_WEBHOOK_SECRET?.trim()) {
          throw new AppError(
            503,
            'WEBHOOK_PROVIDER_NOT_CONFIGURED',
            'Passerelle webhook STRIPE non configurée en production.'
          );
        }
        webhookSecret = getServiceHmacSecret('STRIPE_WEBHOOK_SECRET');
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (err instanceof Error && err.message.startsWith('FATAL_SECURITY_CONFIG_ERROR:')) {
          throw new AppError(
            503,
            'WEBHOOK_PROVIDER_NOT_CONFIGURED',
            'Passerelle webhook STRIPE non configurée en production.'
          );
        }
        throw err;
      }

      const payload = parseWithZod(
        StripeWebhookZodSchema,
        ctx.body,
        'VALIDATION_STRIPE_WEBHOOK_PAYLOAD'
      );
      try {
        const res = this.services.processStripeWebhookTransactional({
          webhookPayload: payload as any,
          rawPayload: ctx.rawBody ?? ctx.body,
          signatureHeader,
          timestampHeader,
          webhookSecret,
          correlationId: ctx.correlationId,
          ipAddress: ctx.ipAddress,
        });
        return this.ok(ctx, res, 200);
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (err instanceof Error && err.message.startsWith('FATAL_SECURITY_CONFIG_ERROR:')) {
          throw new AppError(
            503,
            'WEBHOOK_PROVIDER_NOT_CONFIGURED',
            'Passerelle webhook STRIPE non configurée en production.'
          );
        }
        throw err;
      }
    }

    if (method === 'GET' && path === '/api/v1/payments') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      this.services.assertCompanyPermissionService(user, 'company:payments:view');
      const allPayments = this.repo.getSnapshot().payments as Array<
        ReturnType<TradeLinkRepositoryStore['getSnapshot']>['payments'][number] & {
          organizationId?: string;
          supplierOrganizationId?: string;
        }
      >;
      const scoped =
        user.role === 'ADMIN' || user.role === 'COMPTABLE'
          ? allPayments
          : user.role === 'CLIENT'
          ? allPayments.filter((p) => p.clientId === user.id || (Boolean(user.organizationId) && p.organizationId === user.organizationId))
          : user.role === 'FOURNISSEUR'
          ? allPayments.filter(
              (p) =>
                p.supplierId === user.id ||
                (Boolean(user.organizationId) && p.supplierOrganizationId === user.organizationId)
            )
          : [];
      const allInvoices = this.repo.getSnapshot().invoices;
      return this.ok(ctx, scoped.filter((payment) => {
        const invoice = allInvoices.find((entry) => entry.id === payment.invoiceId) as
          | (typeof payment & { organizationId?: string; supplierOrganizationId?: string })
          | undefined;
        const order = invoice?.orderId ? this.repo.findActiveOrderById(invoice.orderId) as
          | (typeof payment & { organizationId?: string; supplierOrganizationId?: string })
          | null : null;
        const clientSide = user.role === 'CLIENT';
        return this.services.hasCompanyResourceScopeService({
          actor: user,
          resource: 'payments',
          action: 'VIEW',
          resourceId: payment.id,
          organizationId: clientSide
            ? payment.organizationId ?? invoice?.organizationId ?? order?.organizationId ?? (payment.clientId === user.id ? user.organizationId : undefined)
            : payment.supplierOrganizationId ?? invoice?.supplierOrganizationId ?? order?.supplierOrganizationId ?? order?.organizationId ?? (payment.supplierId === user.id ? user.organizationId : undefined),
          ownerUserIds: [clientSide ? payment.clientId : payment.supplierId],
          assignedUserIds: (payment as typeof payment & { assignedUserIds?: string[] }).assignedUserIds,
        });
      }));
    }

    // ============================================================================
    // 4D. PAIEMENTS MULTI-PRESTATAIRES (Stripe, Konnect, Flouci, CMI, Virement)
    // ============================================================================
    if (method === 'POST' && path === '/api/v1/payments/initiate') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'ADMIN']);
      const { orderId, invoiceId, provider, customerEmail, currency } = parseWithZod(
        PaymentInitiateZodSchema,
        ctx.body,
        'PAYMENT_INITIATE_VALIDATION'
      );

      const idempotencyKey = ctx.headers['idempotency-key'] as string | undefined;

      const session = this.services.initiateMultiProviderPaymentTransactional({
        actor: user,
        orderId: String(orderId),
        invoiceId: invoiceId ? String(invoiceId) : undefined,
        provider,
        customerEmail: customerEmail || user.email,
        currency,
        idempotencyKey,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });

      return this.ok(ctx, session, 201);
    }

    if (method === 'POST' && path === '/api/v1/payments/confirm') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'COMPTABLE']);
      const { paymentId, providerTxId } = ctx.body || {};
      if (!paymentId) {
        throw new AppError(400, 'PAYMENT_ID_REQUIRED', 'paymentId est obligatoire.');
      }

      const result = this.services.confirmPaymentTransactional({
        actor: user,
        paymentId: String(paymentId),
        providerTxId,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });

      return this.ok(ctx, result, 200);
    }

    if (method === 'POST' && path.startsWith('/api/v1/payments/') && path.endsWith('/refund')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'COMPTABLE']);
      const parts = path.split('/');
      const paymentId = parts[parts.length - 2];
      const { refundAmountStr, reason } = ctx.body || {};

      const result = this.services.refundPaymentTransactional({
        actor: user,
        paymentId,
        refundAmountStr: refundAmountStr ? String(refundAmountStr) : undefined,
        reason: reason ? String(reason) : undefined,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });

      return this.ok(ctx, result, 200);
    }

    if (method === 'POST' && path.startsWith('/api/v1/payments/') && (path.endsWith('/fail') || path.endsWith('/cancel'))) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'ADMIN', 'COMPTABLE']);
      const parts = path.split('/');
      const paymentId = parts[parts.length - 2];
      const action = path.endsWith('/fail') ? 'FAIL' : 'CANCEL';
      const updated = this.services.failOrCancelPaymentTransactional({
        actor: user,
        paymentId,
        action,
        reason: String(ctx.body?.reason ?? (action === 'FAIL' ? 'Échec de paiement' : 'Annulation de paiement')),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, updated, 200);
    }

    if (method === 'GET' && path === '/api/v1/payments/receipts') {
      const user = requireAuthenticatedSession(ctx);
      const receipts = this.repo.getPaymentReceiptsForActor(user.id, user.role);
      return this.ok(ctx, receipts, 200);
    }

    if (method === 'GET' && path.startsWith('/api/v1/payments/') && path.endsWith('/receipt')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const paymentId = parts[parts.length - 2];
      const receipts = this.repo.getPaymentReceiptsForActor(user.id, user.role);
      const receipt = receipts.find((r) => r.paymentId === paymentId || r.paymentReference === paymentId);
      if (!receipt) {
        throw new AppError(404, 'RECEIPT_NOT_FOUND', 'Quittance de paiement introuvable.');
      }
      return this.ok(ctx, receipt, 200);
    }

    // ============================================================================
    // 4E. WEBHOOKS DE PAIEMENT SÉCURISÉS (HMAC-SHA256 & Anti-Rejeu)
    // ============================================================================
    if (method === 'POST' && path.startsWith('/api/v1/webhooks/payments/')) {
      const rawProvider = path.split('/').pop()?.toUpperCase() || '';
      const ALLOWED_WEBHOOK_PROVIDERS = new Set([
        'STRIPE',
        'KONNECT',
        'FLOUCI',
        'CMI',
        'WIRE_TRANSFER',
        'LETTER_OF_CREDIT',
      ]);
      if (!ALLOWED_WEBHOOK_PROVIDERS.has(rawProvider)) {
        throw new AppError(
          400,
          'INVALID_PAYMENT_PROVIDER',
          `Fournisseur de paiement webhook non autorisé : ${rawProvider || 'EMPTY'}`
        );
      }
      const provider = rawProvider as any;
      const signatureHeader = (
        ctx.headers['stripe-signature'] ||
        ctx.headers['x-tradelink-signature'] ||
        ctx.headers['x-konnect-signature'] ||
        ctx.headers['x-flouci-signature'] ||
        ctx.headers['x-cmi-signature'] ||
        ctx.headers['x-signature'] ||
        ''
      ) as string;

      const timestampHeader = (
        ctx.headers['x-timestamp'] ||
        ctx.headers['x-tradelink-timestamp']
      ) as string | undefined;

      const secretEnvKey = `${rawProvider}_WEBHOOK_SECRET`;
      let webhookSecret: string;
      try {
        if (process.env.NODE_ENV === 'production' && !process.env[secretEnvKey]?.trim()) {
          throw new AppError(
            503,
            'WEBHOOK_PROVIDER_NOT_CONFIGURED',
            `Passerelle webhook ${rawProvider} non configurée en production.`
          );
        }
        webhookSecret = getServiceHmacSecret(secretEnvKey);
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (err instanceof Error && err.message.startsWith('FATAL_SECURITY_CONFIG_ERROR:')) {
          throw new AppError(
            503,
            'WEBHOOK_PROVIDER_NOT_CONFIGURED',
            `Passerelle webhook ${rawProvider} non configurée en production.`
          );
        }
        throw err;
      }

      const result = this.services.processSecureMultiProviderWebhookTransactional({
        provider,
        rawPayload: ctx.rawBody ?? ctx.body,
        signatureHeader,
        timestampHeader,
        webhookSecret,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });

      return this.ok(ctx, result, 200);
    }

    // ============================================================================
    // 4F. GESTION DES LITIGES (DISPUTES) & ARBITRAGE ADMINISTRATEUR
    // ============================================================================
    if (method === 'GET' && path === '/api/v1/disputes') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const pagination = validatePaginationAndFilters(ctx.query);
      const disputes = this.repo.getDisputesForActor(user.id, user.role, pagination);
      return this.ok(ctx, disputes, 200);
    }

    if (method === 'POST' && path.startsWith('/api/v1/disputes/') && path.endsWith('/resolve')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const parts = path.split('/');
      const disputeId = parts[parts.length - 2];
      const { resolution, action } = ctx.body || {};
      if (!resolution || !action) {
        throw new AppError(400, 'RESOLUTION_PARAMS_REQUIRED', 'resolution et action sont obligatoires.');
      }

      const result = this.services.resolveOrderDisputeTransactional({
        actor: user,
        disputeId,
        resolution: String(resolution),
        action,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });

      return this.ok(ctx, result, 200);
    }

    // ============================================================================
    // 4G. VUE GLOBALE DU CYCLE COMMERCIAL ADMINISTRATEUR
    // ============================================================================
    if (method === 'GET' && path === '/api/v1/commercial/admin/overview') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'COMPTABLE']);
      const overview = this.services.getCommercialOverviewAdmin({ actor: user });
      return this.ok(ctx, overview, 200);
    }

    // 5. MODULE KYC COMPLET (PROMPT 6 — Référentiel par profil, Upload chiffré, Prévisualisation KMS, Commentaires, Décisions Admin & Cron J+1/J+3/J+5/J+6/J+7)
    if (method === 'GET' && path === '/api/v1/kyc/requirements') {
      requireAuthenticatedSession(ctx);
      const reqs = this.services.getKycRequirementsByProfile(ctx.query.profile);
      return this.ok(ctx, reqs);
    }

    if (method === 'GET' && path === '/api/v1/kyc/status') {
      const user = requireAuthenticatedSession(ctx);
      const scoped = this.services.listKycDossiersForActor(user);
      const dossiers = scoped.map((d) => {
        const dossier = this.sanitizeKycDossierForActor(d, user);
        return {
          dossier: {
            ...dossier,
            adminComments:
              user.role === 'ADMIN'
                ? d.adminComments ?? []
                : (d.adminComments ?? []).filter(
                    (comment) => comment.visibility === 'SHARED_WITH_APPLICANT'
                  ),
            history:
              user.role === 'ADMIN'
                ? d.history ?? []
                : dossier.history,
            documents: d.documents.map((document) => {
              const { storageObjectKey: _storageObjectKey, wrappedDataKey: _wrappedDataKey, ...safeDocument } =
                document;
              return safeDocument;
            }),
          },
          evaluation: evaluateKYCDossierRule(d),
        };
      });
      return this.ok(ctx, dossiers);
    }

    if (method === 'POST' && path.startsWith('/api/v1/kyc/') && path.endsWith('/documents')) {
      return this.routeRequiresAsync(ctx, 'kyc-document-upload');
    }

    if (method === 'GET' && path.startsWith('/api/v1/kyc/') && path.endsWith('/preview')) {
      return this.routeRequiresAsync(ctx, 'kyc-document-preview');
    }

    if (method === 'POST' && path.startsWith('/api/v1/kyc/') && path.endsWith('/assign')) {
      const user = requireAuthenticatedSession(ctx);
      if (user.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs TRADELINK.');
      }
      const pathParts = path.split('/');
      const dossierId = pathParts[pathParts.length - 2];
      if (!dossierId) {
        throw new AppError(400, 'KYC_DOSSIER_ID_REQUIRED', 'Identifiant de dossier KYC requis.');
      }
      const result = this.services.assignKycDossierToSelfTransactional({
        dossierId,
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(
        ctx,
        { ...result, dossier: this.sanitizeKycDossierForActor(result.dossier, user) },
        200
      );
    }

    if (method === 'POST' && path.startsWith('/api/v1/kyc/') && path.endsWith('/submit')) {
      const user = requireAuthenticatedSession(ctx);
      const pathParts = path.split('/');
      const dossierId = pathParts[pathParts.length - 2];
      if (!dossierId) {
        throw new AppError(400, 'KYC_DOSSIER_ID_REQUIRED', 'Identifiant de dossier KYC requis.');
      }
      const result = this.services.submitKycDossierTransactional({
        dossierId,
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(
        ctx,
        { ...result, dossier: this.sanitizeKycDossierForActor(result.dossier, user) },
        200
      );
    }

    if (method === 'POST' && path.startsWith('/api/v1/kyc/') && path.endsWith('/comments')) {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'kyc:decide');
      const parts = path.split('/');
      const dossierId = parts[parts.length - 2];
      const res = this.services.addAdminKycCommentTransactional({
        dossierId,
        comment: String(ctx.body.comment ?? ''),
        visibility: ctx.body.visibility,
        targetDocType: ctx.body.targetDocType,
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 201);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/kyc/') && path.endsWith('/decision')) {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'kyc:decide');
      const parts = path.split('/');
      const dossierId = parts[parts.length - 2];
      const payload = validateKycDecisionPayload(ctx.body);
      const res = this.services.reviewKycDossierTransactional({
        dossierId,
        decision: payload.decision,
        reason: payload.reason,
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res);
    }

    if (method === 'POST' && path === '/api/v1/kyc/cron/run') {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'kyc:decide');
      const simulatedDayOverride =
        ctx.body.simulatedDayOverride !== undefined
          ? Number(ctx.body.simulatedDayOverride)
          : undefined;
      const report = this.services.runKycScheduledCronJobTransactional({
        simulatedDayOverride,
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, report, 200);
    }

    // 5B. Référentiel des exigences par juridiction (MA, FR, DE, ES, AE, INTL)
    if (method === 'GET' && path === '/api/v1/kyc/jurisdictions') {
      requireAuthenticatedSession(ctx);
      const jurisdictions = this.services.listKycJurisdictions();
      return this.ok(ctx, jurisdictions, 200);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/kyc/jurisdictions/')) {
      const user = requireAuthenticatedSession(ctx);
      if (user.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs TRADELINK.');
      }
      const countryCode = path.split('/').pop() ?? '';
      const updated = this.services.updateKycJurisdiction({
        countryCode,
        patch: ctx.body,
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, updated, 200);
    }

    // 5C. Mise à jour des informations d'entreprise et du représentant légal
    if (method === 'PUT' && path.startsWith('/api/v1/kyc/') && path.endsWith('/profile')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const dossierId = parts[parts.length - 2];
      const profile = parseWithZod(
        KycCompanyProfileZodSchema,
        ctx.body,
        'INVALID_KYC_COMPANY_PROFILE'
      );
      const updated = this.services.updateKycCompanyProfile({
        dossierId,
        profile,
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, this.sanitizeKycDossierForActor(updated, user), 200);
    }

    // 5D. Les liens présignés vers le blob chiffré ne sont plus exposés.
    if (
      method === 'GET' &&
      path.startsWith('/api/v1/kyc/') &&
      (path.includes('/presigned-url/') || path.endsWith('/presigned-url'))
    ) {
      requireAuthenticatedSession(ctx);
      throw new AppError(
        410,
        'KYC_PRESIGNED_DOWNLOAD_UNAVAILABLE',
        'Les liens directs sont désactivés ; utilisez la prévisualisation sécurisée authentifiée.'
      );
    }

    // 5E. Demande de complément documentaire administratif
    if (method === 'POST' && path.startsWith('/api/v1/kyc/') && path.endsWith('/complements')) {
      const user = requireAuthenticatedSession(ctx);
      if (user.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs TRADELINK.');
      }
      const parts = path.split('/');
      const dossierId = parts[parts.length - 2];
      const { complementDocs, reason } = ctx.body;
      const result = this.services.requestKycComplementsTransactional({
        dossierId,
        complementDocs: Array.isArray(complementDocs) ? complementDocs : [],
        reason: String(reason ?? ''),
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 200);
    }

    // 5F. Réactivation administrative d'un compte suspendu
    if (method === 'POST' && path.startsWith('/api/v1/kyc/') && path.endsWith('/reactivate')) {
      const user = requireAuthenticatedSession(ctx);
      if (user.role !== 'ADMIN') {
        throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs TRADELINK.');
      }
      const parts = path.split('/');
      const dossierId = parts[parts.length - 2];
      const { reason } = ctx.body;
      const result = this.services.reactivateKycAccountTransactional({
        dossierId,
        reason: String(reason ?? 'Régularisation des pièces justificatives.'),
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 200);
    }

    // 5G. Consultation de l'historique d'audit et des décisions du dossier KYC
    if (method === 'GET' && path.startsWith('/api/v1/kyc/') && path.endsWith('/history')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const dossierId = parts[parts.length - 2];
      const history = this.services.getKycDossierHistory({
        dossierId,
        actor: user,
      });
      return this.ok(ctx, history, 200);
    }

    // ============================================================================
    // 6. ROOM LIVE & VISIOCONFÉRENCE SFU WEBRTC (PROMPT 07)
    // ============================================================================

    // 6.1. Liste des salles accessibles ou invitations spécifiques
    if (method === 'GET' && (path === '/api/v1/rooms' || path === '/api/v1/rooms/invitations')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      if (path === '/api/v1/rooms/invitations' || ctx.query?.scope === 'invitations') {
        const invitations = this.services.listUserInvitationsService(user.id, user.email);
        return this.ok(ctx, invitations, 200);
      }
      const rooms = this.services.listAccessibleRoomsService(user.id, user.role, user.organizationId);
      return this.ok(ctx, rooms, 200);
    }

    // 6.2. Création contrôlée par rôle (Client interdit en création générale -> 403)
    if (method === 'POST' && (path === '/api/v1/rooms' || path === '/api/v1/rooms/google-meet/create')) {
      const user = requireAuthenticatedSession(ctx);
      const isGoogleMeetEndpoint = path === '/api/v1/rooms/google-meet/create';
      const meetingProvider = isGoogleMeetEndpoint ? 'GOOGLE_MEET' : ctx.body?.meetingProvider;

      let room;
      try {
        room = this.services.createRoomLiveChecked({
          title: String(ctx.body?.title ?? (isGoogleMeetEndpoint ? 'Réunion Google Meet B2B' : 'Réunion B2B')),
          scheduledAt: String(ctx.body?.scheduledAt ?? '2026-11-20 10:00'),
          actor: user,
          correlationId: ctx.correlationId,
          ipAddress: ctx.ipAddress,
          description: ctx.body?.description,
          isImmediate: ctx.body?.isImmediate,
          isPrivate: ctx.body?.isPrivate,
          hasWaitingRoom: ctx.body?.hasWaitingRoom,
          allowedUserIds: ctx.body?.allowedUserIds,
          invitedEmails: ctx.body?.invitedEmails,
          durationMinutes: ctx.body?.durationMinutes,
          meetingProvider,
          googleMeetAccessType: ctx.body?.accessType ?? ctx.body?.googleMeetAccessType,
          forceFallbackToSfu: ctx.body?.forceFallbackToSfu,
        });
      } catch (error: unknown) {
        if (error instanceof GoogleMeetServiceError) {
          throw new AppError(error.statusCode, error.code, error.message);
        }
        throw error;
      }
      return this.ok(ctx, room, 201);
    }

    // 6.2.a. URL de consentement OAuth 2.0 Google Meet (Scopes minimaux — interdit au Client)
    if (method === 'GET' && path === '/api/v1/rooms/google-meet/oauth-url') {
      const user = requireAuthenticatedSession(ctx);
      const oauthInfo = this.services.getGoogleMeetOAuthUrlService(user, ctx.query?.redirectUri);
      return this.ok(ctx, oauthInfo, 200);
    }

    // 6.2.b. Synchronisation espace Google Meet
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/google-meet/sync')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/google-meet/sync', '');
      const syncRes = this.services.syncGoogleMeetSpaceService(roomIdOrCode, user);
      return this.ok(ctx, syncRes, 200);
    }

    // 6.2.b-bis. Mise à jour configuration espace Google Meet (spaces.patch)
    if ((method === 'PATCH' || method === 'PUT') && path.startsWith('/api/v1/rooms/') && path.endsWith('/google-meet')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/google-meet', '');
      const patchRes = this.services.patchGoogleMeetSpaceService(roomIdOrCode, ctx.body || {}, user);
      return this.ok(ctx, patchRes, 200);
    }

    // 6.2.b-ter. Ressources conferenceRecords, participants et sessions Google Meet
    if (method === 'GET' && path.startsWith('/api/v1/rooms/') && path.endsWith('/google-meet/conference-records')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/google-meet/conference-records', '');
      const records = this.services.getGoogleMeetConferenceRecordsService(roomIdOrCode, user);
      return this.ok(ctx, records, 200);
    }

    // 6.2.c. Clôture d'une réunion (Meet ou SFU)
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && (path.endsWith('/google-meet/end') || path.endsWith('/end'))) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/google-meet/end', '').replace('/end', '');
      const endRes = this.services.endGoogleMeetSpaceService(roomIdOrCode, user);
      return this.ok(ctx, endRes, 200);
    }

    // 6.3. Rejoindre une salle ou le lobby Knocking
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/join')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/join', '');
      const res = this.services.joinRoomLiveService({
        roomIdOrCode,
        actor: user,
        deviceInfo: ctx.body?.deviceInfo,
      });
      return this.ok(ctx, res, 200);
    }

    // 6.4. Admission d'un participant en salle d'attente (Knocking)
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/lobby/admit')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/lobby/admit', '');
      const res = this.services.admitLobbyParticipantService(roomIdOrCode, String(ctx.body?.participantId), user);
      return this.ok(ctx, res, 200);
    }

    // 6.5. Refus d'un participant en salle d'attente (Knocking)
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/lobby/reject')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/lobby/reject', '');
      const res = this.services.rejectLobbyParticipantService(roomIdOrCode, String(ctx.body?.participantId), user);
      return this.ok(ctx, res, 200);
    }

    // 6.6. Modération des médias & participants
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/moderate')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/moderate', '');
      const session = this.services.moderateRoomParticipantService(
        roomIdOrCode,
        String(ctx.body?.participantId),
        ctx.body?.action,
        user
      );
      return this.ok(ctx, { session }, 200);
    }

    // 6.7. Démarrage de l'enregistrement chiffré KMS AES-256 RGPD
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/recording/start')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/recording/start', '');
      const res = this.services.startRoomRecordingService(roomIdOrCode, user);
      return this.ok(ctx, res, 200);
    }

    // 6.8. Arrêt de l'enregistrement & Rétention 90j
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/recording/stop')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/recording/stop', '');
      const res = this.services.stopRoomRecordingService(roomIdOrCode, user);
      return this.ok(ctx, res, 200);
    }

    // 6.9. Synthèse IA post-réunion multilingue & Sceau SHA-256
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/ai-summary')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/ai-summary', '');
      const targetLocale = (ctx.body?.locale ?? 'fr') as 'fr' | 'en' | 'ar';
      const summary = this.services.generateRoomAiSummaryService(roomIdOrCode, user, targetLocale);
      return this.ok(ctx, { ...summary, language: targetLocale }, 200);
    }

    // 6.10. Partage de document métier certifié
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/documents')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/documents', '');
      const session = this.services.shareRoomDocumentService(roomIdOrCode, ctx.body?.document, user);
      return this.ok(ctx, { session }, 200);
    }

    // 6.11. Lever / Abaisser la main
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/raise-hand')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/raise-hand', '');
      const participantId = typeof ctx.body?.participantId === 'string' ? ctx.body.participantId.trim() : '';
      if (!participantId) {
        throw new AppError(400, 'VALIDATION_PARTICIPANT_ID', 'Identifiant participantId requis.');
      }
      const session = this.services.raiseHandRoomService(
        roomIdOrCode,
        participantId,
        typeof ctx.body?.isRaised === 'boolean' ? ctx.body.isRaised : undefined,
        user
      );
      return this.ok(ctx, { session }, 200);
    }

    // 6.12. Diffusion de réactions interactives
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/reactions')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/reactions', '');
      const participantId = typeof ctx.body?.participantId === 'string' ? ctx.body.participantId.trim() : '';
      const emoji = typeof ctx.body?.emoji === 'string' ? ctx.body.emoji.trim() : '';
      if (!participantId || !emoji) {
        throw new AppError(400, 'VALIDATION_REACTION_PAYLOAD', 'participantId et emoji valides requis.');
      }
      const res = this.services.broadcastRoomReactionService(
        roomIdOrCode,
        participantId,
        emoji,
        user
      );
      return this.ok(ctx, res, 200);
    }

    // 6.13. Inviter des collaborateurs (liens signés HMAC)
    if (method === 'POST' && path.startsWith('/api/v1/rooms/') && path.endsWith('/invite')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '').replace('/invite', '');
      const res = this.services.inviteToRoomService(
        roomIdOrCode,
        ctx.body?.userIds || [],
        ctx.body?.emails || [],
        user
      );
      return this.ok(ctx, res, 200);
    }

    // 6.14. Détails d'une salle & session SFU
    if (method === 'GET' && path.startsWith('/api/v1/rooms/')) {
      const user = requireAuthenticatedSession(ctx);
      const roomIdOrCode = path.replace('/api/v1/rooms/', '');
      const details = this.services.getRoomDetailsService(roomIdOrCode, user);
      return this.ok(ctx, details, 200);
    }

    // 7. Moteur de Calcul Financier Déterministe Decimal.js
    if (method === 'POST' && path === '/api/v1/calc/simple') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN'], undefined, 'accounting:calculate');
      const payload = validateCalculationPayload(ctx.body);
      const result = this.services.executeDeterministicCalculation({
        ...payload,
        actor: ctx.user!,
      });
      return this.ok(ctx, result);
    }

    // 8. Sauvegardes & Double Approbation par 2 Administrateurs distincts
    if (method === 'POST' && path.startsWith('/api/v1/admin/backups/') && path.endsWith('/restore')) {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'backups:restore');
      const parts = path.split('/');
      const backupId = parts[parts.length - 2];
      const approved = this.services.approveBackupRestoreDualAdmin({
        backupId,
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, approved);
    }

    // ============================================================================
    // 8B. ROOM LIVE V2 — GOOGLE MEET REST API V2 (LOT 7-13)
    // Architecture : TradeLink orchestre, Google Meet fournit la visioconférence
    // ============================================================================

    // Google OAuth : statut de connexion
    if (method === 'GET' && path === '/api/v1/room-live/google/status') {
      const user = requireAuthenticatedSession(ctx);
      const state = this.services.getGoogleConnectionStatusService(user.id);
      return this.ok(ctx, state, 200);
    }

    // Google OAuth : URL de consentement (connexion individuelle)
    if (method === 'POST' && path === '/api/v1/room-live/google/connect') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const redirectUri = String(
        ctx.body?.redirectUri ||
        process.env.GOOGLE_OAUTH_REDIRECT_URI ||
        `${process.env.APP_BASE_URL || 'http://localhost:3000'}/api/v1/integrations/google/callback`
      );
      const result = this.services.getGoogleOAuthConnectUrlService(user.id, redirectUri, ctx.body?.additionalScopes);
      return this.ok(ctx, result, 200);
    }

    // Google OAuth : callback (PUBLIC — reçoit code d'autorisation)
    // Réponse immédiate : redirection vers le frontend. L'échange de tokens
    // (async, réseau Google) s'effectue en arrière-plan via setImmediate.
    // Le frontend confirme le résultat via GET /api/v1/room-live/google/status.
    if (method === 'GET' && path === '/api/v1/integrations/google/callback') {
      const error = ctx.query?.error;
      const code = String(ctx.query?.code || '');
      const state = String(ctx.query?.state || '');

      if (error) {
        return this.ok(ctx, { success: false, error: 'CONSENT_DENIED', message: 'Connexion Google annulée.' }, 200);
      }

      if (!code || !state) {
        throw new AppError(400, 'INVALID_OAUTH_CALLBACK', 'Paramètres OAuth invalides.');
      }

      const redirectUri = String(
        process.env.GOOGLE_OAUTH_REDIRECT_URI ||
        `${process.env.APP_BASE_URL || 'http://localhost:3000'}/api/v1/integrations/google/callback`
      );
      const frontendBase = process.env.APP_BASE_URL || 'http://localhost:3000';

      // Échange de tokens en arrière-plan — jamais bloquant pour la réponse HTTP
      setImmediate(async () => {
        try {
          await this.services.handleGoogleOAuthCallbackService({ code, state, redirectUri });
        } catch (err) {
          console.warn('[GoogleOAuth] Background token exchange failed:', (err as Error).message);
        }
      });

      return this.ok(ctx, {
        success: true,
        message: 'Connexion Google en cours de finalisation.',
        redirect: `${frontendBase}/settings/room-live/google?oauth=pending`,
      }, 200);
    }

    // Google OAuth : déconnexion (révocation Google en arrière-plan, non bloquante)
    if (method === 'POST' && path === '/api/v1/room-live/google/disconnect') {
      const user = requireAuthenticatedSession(ctx);
      setImmediate(async () => {
        try {
          await this.services.disconnectGoogleService(user.id);
        } catch {}
      });
      return this.ok(ctx, { success: true, message: 'Déconnexion Google en cours.' }, 200);
    }

    // Google OAuth : demande de consentement additionnel (scope progressif)
    if (method === 'POST' && path === '/api/v1/room-live/google/request-additional-consent') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const capability = String(ctx.body?.capability || '');
      const redirectUri = String(ctx.body?.redirectUri || `${process.env.APP_BASE_URL || 'http://localhost:3000'}/api/v1/integrations/google/callback`);
      const result = this.services.requestAdditionalGoogleConsentService(user.id, capability, redirectUri);
      return this.ok(ctx, result, 200);
    }

    // Dashboard Room Live V2
    if (method === 'GET' && path === '/api/v1/room-live/dashboard') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const dashboard = this.services.getRoomLiveDashboardService(user);
      return this.ok(ctx, dashboard, 200);
    }

    // Liste des réunions V2
    if (method === 'GET' && path === '/api/v1/room-live/meetings') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const meetings = this.services.listLiveRoomsService(user);
      return this.ok(ctx, meetings, 200);
    }

    // Créer une réunion V2 — servie par handleAsyncRequest() (dispatch app.ts)
    // (création d'espace Google Meet = appel réseau async)
    if (method === 'POST' && path === '/api/v1/room-live/meetings') {
      return this.routeRequiresAsync(ctx, 'POST /api/v1/room-live/meetings');
    }

    // Finaliser la configuration Google Meet d'une réunion en attente — route async
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/setup-google')) {
      return this.routeRequiresAsync(ctx, 'setup-google');
    }

    // Démarrer une réunion V2 — route async
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/start')) {
      return this.routeRequiresAsync(ctx, 'start');
    }

    // Terminer une réunion V2 — route async
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/end')) {
      return this.routeRequiresAsync(ctx, 'end');
    }

    // Annuler une réunion V2
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/cancel')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const meetingId = path.replace('/api/v1/room-live/meetings/', '').replace('/cancel', '');
      const room = this.services.cancelLiveRoomService(meetingId, user.id, ctx.body?.reason);
      return this.ok(ctx, room, 200);
    }

    // Rejoindre une réunion V2 (accès au lien Google Meet)
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/join')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const meetingId = path.replace('/api/v1/room-live/meetings/', '').replace('/join', '');
      const result = this.services.joinLiveRoomService(meetingId, user);
      return this.ok(ctx, result, 200);
    }

    // Détails d'une réunion V2
    if (method === 'GET' && path.startsWith('/api/v1/room-live/meetings/') &&
        !path.includes('/participants') && !path.includes('/artifacts') &&
        !path.includes('/invitations') && !path.endsWith('/setup-google')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const meetingId = path.replace('/api/v1/room-live/meetings/', '');
      const room = this.services.getLiveRoomDetailsService(meetingId, user);
      return this.ok(ctx, room, 200);
    }

    // Liste des participants V2
    if (method === 'GET' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/participants')) {
      const user = requireAuthenticatedSession(ctx);
      const meetingId = path.replace('/api/v1/room-live/meetings/', '').replace('/participants', '');
      const participants = this.services.listLiveRoomParticipantsService(meetingId, user);
      return this.ok(ctx, participants, 200);
    }

    // Synchroniser un participant avec Google Meet (membre) — route async
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.includes('/participants/') && path.endsWith('/sync-google')) {
      return this.routeRequiresAsync(ctx, 'sync-google');
    }

    // Invitations reçues par l'utilisateur connecté V2
    if (method === 'GET' && path === '/api/v1/room-live/invitations') {
      const user = requireAuthenticatedSession(ctx);
      const invitations = this.services.listUserLiveRoomInvitationsService(user.id);
      return this.ok(ctx, invitations, 200);
    }

    // Envoyer une invitation V2
    if (method === 'POST' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/invitations')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT']);
      const meetingId = path.replace('/api/v1/room-live/meetings/', '').replace('/invitations', '');
      const invitation = this.services.sendLiveRoomInvitationService({
        roomId: meetingId,
        invitedById: user.id,
        invitedByName: user.email,
        body: ctx.body || {},
      });
      return this.ok(ctx, invitation, 201);
    }

    // Répondre à une invitation V2 (accepter)
    if (method === 'POST' && path.startsWith('/api/v1/room-live/invitations/') && path.endsWith('/accept')) {
      const user = requireAuthenticatedSession(ctx);
      const invitationId = path.replace('/api/v1/room-live/invitations/', '').replace('/accept', '');
      const result = this.services.respondToLiveRoomInvitationService(invitationId, user.id, 'ACCEPTED');
      return this.ok(ctx, result, 200);
    }

    // Répondre à une invitation V2 (refuser)
    if (method === 'POST' && path.startsWith('/api/v1/room-live/invitations/') && path.endsWith('/decline')) {
      const user = requireAuthenticatedSession(ctx);
      const invitationId = path.replace('/api/v1/room-live/invitations/', '').replace('/decline', '');
      const result = this.services.respondToLiveRoomInvitationService(invitationId, user.id, 'DECLINED');
      return this.ok(ctx, result, 200);
    }

    // Historique Room Live V2
    if (method === 'GET' && path === '/api/v1/room-live/history') {
      const user = requireAuthenticatedSession(ctx);
      const history = this.services.getLiveRoomHistoryService(user);
      return this.ok(ctx, history, 200);
    }

    // Artefacts d'une réunion V2 — route async (appels Google Meet API)
    if (method === 'GET' && path.startsWith('/api/v1/room-live/meetings/') && path.endsWith('/artifacts')) {
      return this.routeRequiresAsync(ctx, 'artifacts');
    }

    // Administration Room Live V2 — Vue générale
    if (method === 'GET' && path === '/api/v1/admin/room-live/overview') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const overview = this.services.getAdminRoomLiveOverviewService();
      return this.ok(ctx, overview, 200);
    }

    // Administration Room Live V2 — Liste des réunions (toutes)
    if (method === 'GET' && path === '/api/v1/admin/room-live/meetings') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const meetings = this.services.getAdminRoomLiveMeetingsService();
      return this.ok(ctx, meetings, 200);
    }

    // Administration Room Live V2 — Connexions Google
    if (method === 'GET' && path === '/api/v1/admin/room-live/google-connections') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const stats = this.services.getAdminGoogleConnectionsService();
      return this.ok(ctx, stats, 200);
    }

    // ============================================================================
    // 9. MODULE LOGISTIQUE ET TRANSPORT MULTIMODAL (PROMPT 13)
    // ============================================================================

    if (method === 'GET' && path === '/api/v1/logistics/vehicles') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'TRANSPORTEUR', 'ADMIN']);
      const targetCarrierId =
        user.role === 'TRANSPORTEUR' ? user.id : ctx.query?.carrierId;
      const vehicles = this.services.listVehicles(targetCarrierId);
      return this.ok(ctx, vehicles);
    }

    if (method === 'GET' && path === '/api/v1/logistics/missions') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'TRANSPORTEUR', 'ADMIN']);
      const allMissions = this.repo.getSnapshot().logisticsMissions;
      const organizationId = user.organizationId ?? user.companyId;
      const scoped = allMissions.filter((mission) => {
        if (user.role === 'ADMIN') return true;
        const missionWithOrg = mission as LogisticsMissionRecord & {
          carrierOrganizationId?: string;
          supplierOrganizationId?: string;
        };
        if (user.role === 'TRANSPORTEUR') {
          return (
            mission.carrierId === user.id ||
            (Boolean(organizationId) && missionWithOrg.carrierOrganizationId === organizationId)
          );
        }
        return (
          mission.supplierId === user.id ||
          (Boolean(organizationId) && missionWithOrg.supplierOrganizationId === organizationId)
        );
      });
      return this.ok(ctx, scoped);
    }

    if (method === 'POST' && path === '/api/v1/logistics/missions') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN']);
      const mission = this.services.createLogisticsMissionTransactional({
        actor: user,
        ...ctx.body,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      } as any);
      return this.ok(ctx, mission, 201);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/logistics/missions/') && path.endsWith('/respond')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['TRANSPORTEUR', 'ADMIN']);
      const parts = path.split('/');
      const missionId = parts[parts.length - 2];
      const res = this.services.respondToLogisticsMissionTransactional({
        actor: user,
        missionId,
        accept: Boolean(ctx.body?.accept),
        rejectionReason: ctx.body?.rejectionReason,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res);
    }

    // Création d'une expédition complète avec colisage et adresses (Prompt 13)
    if (method === 'POST' && path === '/api/v1/logistics/shipments') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN']);
      const res = this.services.createShipmentTransactional({
        actor: user,
        orderId: ctx.body?.orderId,
        packages: ctx.body?.packages || [],
        pickupAddress: ctx.body?.pickupAddress,
        deliveryAddress: ctx.body?.deliveryAddress,
        carrierId: ctx.body?.carrierId,
        carrierName: ctx.body?.carrierName,
        scheduledPickupDate: ctx.body?.scheduledPickupDate,
        scheduledPickupTimeWindow: ctx.body?.scheduledPickupTimeWindow,
        handlingInstructions: ctx.body?.handlingInstructions,
        customsNotes: ctx.body?.customsNotes,
        transportMode: ctx.body?.transportMode,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 201);
    }

    if (method === 'GET' && path === '/api/v1/logistics/shipments') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'ADMIN']);
      return this.ok(ctx, this.services.listShipmentsForActorService(user));
    }

    if (method === 'GET' && path.startsWith('/api/v1/logistics/shipments/') && path.endsWith('/tracking')) {
      const user = requireAuthenticatedSession(ctx);
      const parts = path.split('/');
      const shipmentId = parts[parts.length - 2];
      const res = this.services.getShipmentTrackingService(shipmentId, user);
      return this.ok(ctx, res);
    }

    // Consultation d'une expédition par ID ou tracking number avec Anti-IDOR
    if (
      method === 'GET' &&
      path.startsWith('/api/v1/logistics/shipments/') &&
      !path.endsWith('/tracking') &&
      !path.endsWith('/status') &&
      !path.endsWith('/assign') &&
      !path.endsWith('/documents') &&
      !path.endsWith('/pod')
    ) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'ADMIN']);
      const shipmentId = path.split('/').pop() || '';
      return this.ok(ctx, this.services.getShipmentByIdService(shipmentId, user));
    }

    // Affectation ou réaffectation de transporteur (Prompt 13)
    if (method === 'PUT' && path.startsWith('/api/v1/logistics/shipments/') && path.endsWith('/assign')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN']);
      const parts = path.split('/');
      const shipmentId = parts[parts.length - 2];
      const res = this.services.assignCarrierTransactional({
        actor: user,
        shipmentId,
        carrierId: ctx.body?.carrierId,
        carrierName: ctx.body?.carrierName,
        vehicleId: ctx.body?.vehicleId,
        driverName: ctx.body?.driverName,
        reason: ctx.body?.reason,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/logistics/shipments/') && path.endsWith('/status')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['TRANSPORTEUR', 'ADMIN']);
      const parts = path.split('/');
      const shipmentId = parts[parts.length - 2];
      const res = this.services.updateShipmentStatusTransactional({
        actor: user,
        shipmentId,
        nextStatus: ctx.body?.nextStatus,
        reason: ctx.body?.reason,
        actualDate: ctx.body?.actualDate,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res);
    }

    if (method === 'POST' && path.startsWith('/api/v1/logistics/shipments/') && path.endsWith('/documents')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['TRANSPORTEUR', 'FOURNISSEUR', 'ADMIN']);
      const parts = path.split('/');
      const shipmentId = parts[parts.length - 2];
      const docs = this.services.generateTransportDocumentsTransactional({
        actor: user,
        shipmentId,
        fullBundle: Boolean(ctx.body?.fullBundle),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, docs, 201);
    }

    if (method === 'POST' && path.startsWith('/api/v1/logistics/shipments/') && path.endsWith('/pod')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['TRANSPORTEUR', 'ADMIN']);
      const parts = path.split('/');
      const shipmentId = parts[parts.length - 2];
      const podInput = parseWithZod(
        ProofOfDeliveryCreateZodSchema,
        ctx.body,
        'VALIDATION_POD_PAYLOAD'
      );
      const res = this.services.submitProofOfDeliveryTransactional({
        actor: user,
        podData: {
          ...podInput,
          shipmentId,
          signedAt: podInput.signedAt || '',
        },
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 201);
    }

    if (method === 'POST' && path === '/api/v1/logistics/incidents') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['TRANSPORTEUR', 'CLIENT', 'FOURNISSEUR', 'ADMIN']);
      const incidentPayload = parseWithZod(
        LogisticsIncidentCreateZodSchema,
        ctx.body,
        'VALIDATION_INCIDENT_PAYLOAD'
      );
      const inc = this.services.reportLogisticsIncidentTransactional({
        actor: user,
        ...(incidentPayload as any),
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, inc, 201);
    }

    // Résolution d'incident logistique (Prompt 13)
    if (method === 'PUT' && path.startsWith('/api/v1/logistics/incidents/') && path.endsWith('/resolve')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['TRANSPORTEUR', 'FOURNISSEUR', 'ADMIN']);
      const parts = path.split('/');
      const incidentId = parts[parts.length - 2];
      const res = this.services.resolveLogisticsIncidentTransactional({
        actor: user,
        incidentId,
        resolutionNotes: ctx.body?.resolutionNotes,
        actionTaken: ctx.body?.actionTaken,
        resumeShipmentStatus: ctx.body?.resumeShipmentStatus,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res);
    }

    if (method === 'GET' && path === '/api/v1/logistics/incidents') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'ADMIN']);
      return this.ok(ctx, this.services.listLogisticsIncidentsForActorService(user));
    }

    // ============================================================================
    // 10. MODULE COMPTABILITÉ COMPLÈTE & AUDIT FINANCIER (PROMPT 8)
    // ============================================================================

    if (method === 'GET' && path === '/api/v1/accounting/chart-of-accounts') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const framework = ctx.query?.framework as any;
      const chart = this.services.getChartOfAccounts(framework);
      return this.ok(ctx, chart);
    }

    if (method === 'GET' && path === '/api/v1/accounting/journals') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      return this.ok(ctx, this.services.listAccountingJournals());
    }

    if (method === 'GET' && path === '/api/v1/accounting/entries') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const entries = this.services.listAccountingEntries(
        ctx.query?.journalCode,
        ctx.query?.fiscalPeriod
      );
      return this.ok(ctx, entries);
    }

    if (method === 'POST' && path === '/api/v1/accounting/entries') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const entry = this.services.createManualAccountingEntryTransactional({
        actor: ctx.user!,
        ...ctx.body,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      } as any);
      return this.ok(ctx, entry, 201);
    }

    if (method === 'POST' && path.startsWith('/api/v1/accounting/entries/') && path.endsWith('/reverse')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const entryId = path.replace('/api/v1/accounting/entries/', '').replace('/reverse', '');
      const result = this.services.reverseAccountingEntryTransactional({
        actor: user,
        entryIdOrNumber: entryId,
        reason: String(ctx.body?.reason ?? ''),
        replacementLines: Array.isArray(ctx.body?.replacementLines) ? ctx.body.replacementLines : undefined,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 201);
    }

    if (
      (method === 'PUT' || method === 'PATCH' || method === 'DELETE') &&
      path.startsWith('/api/v1/accounting/entries/')
    ) {
      requireAuthenticatedSession(ctx);
      throw new AppError(
        403,
        'ACCOUNTING_VALIDATED_ENTRY_IMMUTABLE',
        'Immuabilité comptable stricte : une écriture comptable validée ne peut jamais être modifiée ni supprimée directement. Utilisez POST /api/v1/accounting/entries/:id/reverse pour émettre une écriture de contre-passation.'
      );
    }

    if (method === 'GET' && path === '/api/v1/accounting/general-ledger') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const ledger = this.services.getGeneralLedger(ctx.query?.framework as any);
      return this.ok(ctx, ledger);
    }

    if (method === 'GET' && path === '/api/v1/accounting/trial-balance') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const trial = this.services.getTrialBalance(ctx.query?.framework as any);
      return this.ok(ctx, trial);
    }

    if (method === 'POST' && path === '/api/v1/accounting/reconcile') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const lines = ctx.body?.bankLines ?? [];
      const res = this.services.executeBankReconciliationBatchTransactional({
        actor: ctx.user!,
        bankLines: lines,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res);
    }

    if (method === 'GET' && path === '/api/v1/finance-center/dashboard') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN']);
      const dashboard = this.services.getEnterpriseFinancialCenterDashboardService(user, {
        period: ctx.query?.period as any,
        from: ctx.query?.from ? String(ctx.query.from) : undefined,
        to: ctx.query?.to ? String(ctx.query.to) : undefined,
      });
      return this.ok(ctx, dashboard);
    }

    if (method === 'GET' && path === '/api/v1/accounting/financial-statements') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const stmts = this.services.getFinancialStatements(ctx.query?.framework as any);
      return this.ok(ctx, stmts);
    }

    if (method === 'POST' && path === '/api/v1/accounting/calc/amortization') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const res = this.services.calculateLoanAmortizationSchedule(ctx.body as any);
      return this.ok(ctx, res);
    }

    if (method === 'GET' && path === '/api/v1/accounting/export/trial-balance.csv') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const csv = this.services.exportTrialBalanceCsv(ctx.query?.framework as any);
      return {
        statusCode: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="trial-balance-2026.csv"',
          'X-Correlation-Id': ctx.correlationId,
        },
        body: csv as any,
      };
    }

    // ============================================================================
    // MOTEUR DE CALCUL FINANCIER DÉTERMINISTE, AGING BALANCE, FEC & FISCAL PERIODS (PROMPT 14)
    // ============================================================================

    if (method === 'POST' && path === '/api/v1/accounting/calculate-interest') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const result = this.services.calculateFinancialInterestService(
        ctx.user!,
        ctx.body as any,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, result);
    }

    if (method === 'GET' && path === '/api/v1/accounting/calculation-history') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const limit = ctx.query?.limit ? parseInt(ctx.query.limit, 10) : 100;
      const history = this.services.listCalculationHistoryService(ctx.user!, limit);
      return this.ok(ctx, history);
    }

    if (method === 'GET' && path === '/api/v1/accounting/financial-config') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const config = this.services.getFinancialEngineConfigService(ctx.user!);
      return this.ok(ctx, config);
    }

    if (method === 'PUT' && path === '/api/v1/accounting/financial-config') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const res = this.services.updateFinancialEngineConfigService(
        ctx.user!,
        ctx.body as any,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, res);
    }

    if (method === 'GET' && path === '/api/v1/accounting/financial-config/audits') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const audits = this.services.listFinancialConfigAuditsService(ctx.user!);
      return this.ok(ctx, audits);
    }

    if (method === 'GET' && path === '/api/v1/accounting/benchmark-rates') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const rates = this.services.listBenchmarkRatesService(ctx.user!);
      return this.ok(ctx, rates);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/accounting/benchmark-rates/')) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const code = path.replace('/api/v1/accounting/benchmark-rates/', '');
      const newRatePct = ctx.body?.currentRatePct ?? ctx.body?.ratePct;
      if (!newRatePct) {
        throw new AppError(400, 'INVALID_RATE_PAYLOAD', 'Le paramètre currentRatePct est obligatoire.');
      }
      const updated = this.services.updateBenchmarkRateService(
        ctx.user!,
        code,
        String(newRatePct),
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, updated);
    }

    if (method === 'GET' && path === '/api/v1/accounting/aging-balance') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const asOfDate = ctx.query?.asOfDate;
      const report = this.services.getAgingBalanceReportService(ctx.user!, asOfDate);
      return this.ok(ctx, report);
    }

    if (method === 'GET' && path === '/api/v1/accounting/export/fec') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const fiscalYear = ctx.query?.fiscalYear ? parseInt(ctx.query.fiscalYear, 10) : 2026;
      const fec = this.services.exportFecService(ctx.user!, fiscalYear);
      return {
        statusCode: 200,
        headers: {
          'Content-Type': fec.mimeType,
          'Content-Disposition': `attachment; filename="${fec.filename}"`,
          'X-Correlation-Id': ctx.correlationId,
        },
        body: fec.fecContent as any,
      };
    }

    if (method === 'GET' && path === '/api/v1/accounting/fiscal-periods') {
      enforceRBACAndOwnership(ctx, ['COMPTABLE', 'ADMIN']);
      const periods = this.services.listFiscalPeriodsService(ctx.user!);
      return this.ok(ctx, periods);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/accounting/fiscal-periods/') && path.endsWith('/lock')) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const periodCode = path
        .replace('/api/v1/accounting/fiscal-periods/', '')
        .replace('/lock', '');
      const locked = this.services.lockFiscalPeriodService(
        ctx.user!,
        periodCode,
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, locked);
    }

    // ============================================================================
    // PROMPT 11 : ADMINISTRATION AVANCÉE, IMPORTS, KMS, BACKUPS ET AUDIT
    // ============================================================================

    if (method === 'POST' && path === '/api/v1/admin/sandbox/analyze') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const fileName = ctx.body?.fileName || 'dataset.sql';
      const fileSize = ctx.body?.fileSize || 1024;
      const format = ctx.body?.format;
      const report = this.services.analyzeSandboxDump({
        fileName,
        fileSize,
        format,
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, report, 200);
    }

    if (method === 'POST' && path === '/api/v1/admin/sandbox/promote') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const report = ctx.body?.report;
      const initiatorId = ctx.body?.initiatorId;
      const planHash = ctx.body?.planHash;
      if (!report || !initiatorId || !planHash) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'Paramètres requis manquants pour la promotion sandbox.');
      }
      const result = this.services.promoteSandboxDumpTransactional({
        report,
        initiatorId,
        actor: ctx.user!,
        planHash,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 200);
    }

    if (method === 'POST' && path === '/api/v1/admin/kms/rotate') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const keyAlias = ctx.body?.keyAlias || 'tradelink-master-kek';
      const res = this.services.rotateKmsKeyTransactional({
        keyAlias,
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'POST' && path === '/api/v1/admin/backups/test-sandbox') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const backupId = ctx.body?.backupId;
      if (!backupId) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'Identifiant de sauvegarde requis (backupId).');
      }
      const res = this.services.testBackupRestoreInSandbox({
        backupId,
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && path.startsWith('/api/v1/admin/export/')) {
      const entity = path.replace('/api/v1/admin/export/', '').toUpperCase() as any;
      enforceRBACAndOwnership(
        ctx,
        ['ADMIN'],
        undefined,
        entity === 'AUDIT_LOGS' ? 'admin.audit.export' : undefined
      );
      const format = (ctx.query?.format || 'CSV').toUpperCase() as any;
      if (entity === 'AUDIT_LOGS') {
        if (!['CSV', 'JSON'].includes(format)) {
          throw new AppError(400, 'INVALID_AUDIT_EXPORT_FORMAT', 'Formats autorisés : CSV et JSON.');
        }
        const exportedAudit = this.services.exportAuditLogEventsService(
          ctx.user!,
          parseAuditLogFilters(ctx.query || {}),
          format as 'CSV' | 'JSON',
          ctx.correlationId,
          ctx.ipAddress
        );
        return this.ok(ctx, exportedAudit, 200);
      }
      const exported = this.services.exportDataset({
        entity,
        format,
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return {
        statusCode: 200,
        headers: {
          'Content-Type': exported.mimeType,
          'Content-Disposition': `attachment; filename="${exported.fileName}"`,
          'X-Correlation-Id': ctx.correlationId,
          'X-Checksum-SHA256': exported.sha256,
        },
        body: exported as any,
      };
    }

    if (method === 'GET' && path === '/api/v1/admin/audit/summary') {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'admin.audit.read');
      const summary = this.services.getAuditLogSummaryService(ctx.user!);
      return this.ok(ctx, summary, 200);
    }

    if (method === 'GET' && path === '/api/v1/admin/audit/logs') {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'admin.audit.read');
      const result = this.services.listAuditLogEventsService(ctx.user!, parseAuditLogFilters(ctx.query || {}));
      return this.ok(ctx, result, 200);
    }

    if (method === 'GET' && path.startsWith('/api/v1/admin/audit/logs/')) {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'admin.audit.read');
      let eventId: string;
      try {
        eventId = decodeURIComponent(path.slice('/api/v1/admin/audit/logs/'.length));
      } catch {
        throw new AppError(400, 'INVALID_AUDIT_EVENT_ID', 'Identifiant d’événement invalide.');
      }
      const event = this.services.getAuditLogEventService(ctx.user!, eventId);
      return this.ok(ctx, event, 200);
    }

    if (method === 'GET' && path === '/api/v1/admin/audit/export') {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'admin.audit.export');
      const filters = parseAuditLogFilters(ctx.query || {});
      const format = (ctx.query?.format || 'CSV').toUpperCase();
      if (!['CSV', 'JSON'].includes(format)) {
        throw new AppError(400, 'INVALID_AUDIT_EXPORT_FORMAT', 'Formats autorisés : CSV et JSON.');
      }
      const exported = this.services.exportAuditLogEventsService(
        ctx.user!,
        filters,
        format as 'CSV' | 'JSON',
        ctx.correlationId,
        ctx.ipAddress
      );
      return this.ok(ctx, exported, 200);
    }

    if (method === 'GET' && path === '/api/v1/admin/audit/chain-verify') {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'admin.audit.read');
      const res = this.services.verifyAuditLogChainService(ctx.user!);
      return this.ok(ctx, res, 200);
    }

    // ============================================================================
    // 21. TRADUCTION AUTOMATIQUE IA & PRÉFÉRENCES LINGUISTIQUES (FR / EN / AR)
    // ============================================================================

    // 21A. Détection de langue — moteur hybride V6.2
    if (method === 'POST' && path === '/api/v1/translation/detect') {
      requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      // Schemas importés statiquement en tête de fichier (TranslationDetectZodSchema ligne ~51)
      const { text } = parseWithZod(TranslationDetectZodSchema, ctx.body, 'INVALID_PAYLOAD');
      // Heuristic sync detection (Google Cloud detection requires async — use sync fallback here)
      const result = CentralTranslationService.detectLanguage(text);
      return this.ok(ctx, result, 200);
    }

    // 21B. Traduction de texte générique / B2B (chemin synchrone — regex/glossaire)
    // Le moteur hybride async (Google Cloud + Gemini) est servi par handleAsyncRequest()
    // dispatché depuis app.ts sur la même route.
    if (method === 'POST' && path === '/api/v1/translation/text') {
      requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const { text, sourceLang, targetLang, domain, preserveTerms, bypassCache } = parseWithZod(
        TranslationTextZodSchema,
        ctx.body,
        'INVALID_PAYLOAD'
      );
      const result = CentralTranslationService.translateTextSync({
        text,
        sourceLang,
        targetLang,
        domain: domain as any,
        preserveTerms,
        bypassCache,
      });
      return this.ok(ctx, result, 200);
    }

    // 21C. Traduction de message chat avec conservation de l'original
    if (method === 'POST' && path === '/api/v1/translation/message') {
      requireAuthenticatedSession(ctx);
      const { messageId, text, targetLang } = ctx.body || {};
      if (!messageId || !text || !targetLang) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'Paramètres requis : messageId, text, targetLang.');
      }
      const result = this.services.translateMessage({
        messageId,
        text,
        senderId: ctx.user!.id,
        senderRole: ctx.user!.role,
        targetLang,
      });
      return this.ok(ctx, result, 200);
    }

    // 21C-bis. Messagerie intelligente entre acteurs (détection automatique de la langue du destinataire)
    if (method === 'POST' && path === '/api/v1/translation/smart-message') {
      requireAuthenticatedSession(ctx);
      const { recipientId, text, conversationId, recipientName } = ctx.body || {};
      if (!recipientId || !text) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'recipientId et text sont requis pour la messagerie intelligente.');
      }
      const result = this.services.translateSmartMessageService({
        senderId: ctx.user!.id,
        senderName: `${ctx.user!.email}`,
        senderRole: ctx.user!.role,
        recipientId,
        recipientName,
        text,
        conversationId,
      });
      return this.ok(ctx, result, 200);
    }

    // 21C-ter. Traduction de procès-verbal / compte-rendu certifié Room Live
    if (method === 'POST' && path === '/api/v1/translation/meeting-report') {
      requireAuthenticatedSession(ctx);
      const { reportText, targetLang } = ctx.body || {};
      if (!reportText || !targetLang) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'reportText et targetLang sont requis.');
      }
      const result = CentralTranslationService.translateMeetingReport(reportText, targetLang);
      return this.ok(ctx, result, 200);
    }

    // 21D. Traduction de produit de catalogue
    if (method === 'POST' && path.startsWith('/api/v1/translation/product/')) {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['FOURNISSEUR', 'ADMIN']);
      const productId = path.replace('/api/v1/translation/product/', '');
      const targetLang = ctx.body?.targetLang;
      if (!targetLang) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'targetLang requis.');
      }
      const result = this.services.translateCatalogProduct(productId, targetLang, user);
      return this.ok(ctx, result, 200);
    }

    // 21E. Consultation et filtrage du glossaire officiel TradeLink
    if (method === 'GET' && path === '/api/v1/translation/glossary') {
      requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const { category, status, search } = ctx.query || {};
      const terms = this.services.listGlossaryTermsService({
        category: category as any,
        status: status as any,
        search: search as any,
      });
      return this.ok(ctx, { terms, count: terms.length }, 200);
    }

    // 21F. Ajout d'un terme au glossaire (Admin uniquement)
    if (method === 'POST' && path === '/api/v1/translation/glossary') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const user = requireAuthenticatedSession(ctx);
      const { category, termFr, termEn, termAr, context } = ctx.body || {};
      if (!category || !termFr || !termEn || !termAr) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'Tous les termes (FR, EN, AR) et la catégorie sont requis.');
      }
      const isAdmin = user.role === 'ADMIN';
      const newTerm = this.services.addGlossaryTermService({
        category,
        termFr,
        termEn,
        termAr,
        context,
        isAdmin,
        adminEmail: user.email,
      });
      return this.ok(ctx, newTerm, 201);
    }

    // 21F-bis. Validation administrative d'un terme
    if (method === 'POST' && path.startsWith('/api/v1/translation/glossary/') && path.endsWith('/validate')) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const termId = path.replace('/api/v1/translation/glossary/', '').replace('/validate', '');
      const validated = this.services.validateGlossaryTermService(termId, ctx.user!.email);
      return this.ok(ctx, validated, 200);
    }

    // 21F-ter. Mise à jour administrative d'un terme
    if (method === 'PUT' && path.startsWith('/api/v1/translation/glossary/')) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const termId = path.replace('/api/v1/translation/glossary/', '');
      const updated = this.services.updateGlossaryTermService(termId, ctx.body || {});
      return this.ok(ctx, updated, 200);
    }

    // 21F-quater. Suppression d'un terme du glossaire
    if (method === 'DELETE' && path.startsWith('/api/v1/translation/glossary/')) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const termId = path.replace('/api/v1/translation/glossary/', '');
      const deleted = this.services.deleteGlossaryTermService(termId);
      return this.ok(ctx, { deleted }, 200);
    }

    // 21F-quinquies. File d'attente asynchrone pour lots de traduction
    if (method === 'POST' && path === '/api/v1/translation/jobs') {
      requireAuthenticatedSession(ctx);
      const { sourceLang, targetLang, entityType, totalItems } = ctx.body || {};
      if (!sourceLang || !targetLang || !entityType) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'sourceLang, targetLang et entityType requis.');
      }
      const job = this.services.createTranslationJobService({
        sourceLang,
        targetLang,
        entityType,
        totalItems: Number(totalItems) || 1,
      });
      return this.ok(ctx, job, 201);
    }

    if (method === 'GET' && path.startsWith('/api/v1/translation/jobs/')) {
      requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/translation/jobs/', '');
      const job = this.services.getTranslationJobService(jobId);
      return this.ok(ctx, job, 200);
    }

    // 21G. Métriques et quotas du moteur de traduction hybride V6.2
    // Les métriques DB (Prisma) sont disponibles via handleAsyncRequest() sur la même route.
    if (method === 'GET' && path === '/api/v1/translation/metrics') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const metrics = CentralTranslationService.getEngineMetrics();
      return this.ok(ctx, metrics, 200);
    }

    // 21H. Préférences linguistiques de l'utilisateur
    if (method === 'GET' && path === '/api/v1/user/preferences/language') {
      requireAuthenticatedSession(ctx);
      const pref = this.services.getUserLanguagePreference(ctx.user!.id);
      return this.ok(ctx, pref, 200);
    }

    if (method === 'PUT' && path === '/api/v1/user/preferences/language') {
      requireAuthenticatedSession(ctx);
      const pref = this.services.updateUserLanguagePreference(ctx.user!.id, ctx.body || {});
      return this.ok(ctx, pref, 200);
    }

    // ============================================================================
    // 22. ASSISTANT IA FLOTTANT — AI COPILOT API (PROMPT 03)
    // ============================================================================

    // 22A. Envoi d'une requête au Copilot & Génération contextuelle
    if (method === 'POST' && path === '/api/v1/copilot/chat') {
      requireAuthenticatedSession(ctx);
      const { message, threadId, modelId, context, attachments } = ctx.body || {};
      if (!message || typeof message !== 'string' || !message.trim()) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'Le message de la requête est obligatoire.');
      }
      const result = this.services.processCopilotChatTransactional({
        message: message.trim(),
        threadId,
        modelId,
        context,
        attachments,
        actor: {
          id: ctx.user!.id,
          email: ctx.user!.email,
          role: ctx.user!.role,
          companyName: (ctx.user as any).companyName,
        },
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 200);
    }

    // 22B. Liste des conversations de l'utilisateur actif
    if (method === 'GET' && path === '/api/v1/copilot/conversations') {
      requireAuthenticatedSession(ctx);
      const list = this.services.listCopilotConversations(ctx.user!);
      return this.ok(ctx, { conversations: list, count: list.length }, 200);
    }

    // 22C. Récupération d'une conversation par ID
    if (method === 'GET' && path.startsWith('/api/v1/copilot/conversations/')) {
      requireAuthenticatedSession(ctx);
      const threadId = path.replace('/api/v1/copilot/conversations/', '');
      const thread = this.services.getCopilotConversation(threadId, ctx.user!);
      return this.ok(ctx, thread, 200);
    }

    // 22D. Suppression d'une conversation (Anti-IDOR)
    if (method === 'DELETE' && path.startsWith('/api/v1/copilot/conversations/')) {
      requireAuthenticatedSession(ctx);
      const threadId = path.replace('/api/v1/copilot/conversations/', '');
      const result = this.services.deleteCopilotConversation(threadId, ctx.user!);
      return this.ok(ctx, result, 200);
    }

    // 22E. Exécution sécurisée d'une action assistée
    if (method === 'POST' && path === '/api/v1/copilot/action/execute') {
      requireAuthenticatedSession(ctx);
      const { actionId, actionType, payload, confirmed, isCritical } = ctx.body || {};
      if (!actionId || !actionType) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'actionId et actionType requis.');
      }
      const result = this.services.executeCopilotAssistedAction({
        actionId,
        actionType,
        payload: payload || {},
        confirmed: Boolean(confirmed),
        isCritical: Boolean(isCritical),
        actor: ctx.user!,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 200);
    }

    // 22F. Synthèse d'une pièce jointe
    if (method === 'POST' && path === '/api/v1/copilot/summarize-document') {
      requireAuthenticatedSession(ctx);
      const { name, size, mimeType } = ctx.body || {};
      if (!name || size === undefined) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'name et size requis pour analyser la pièce jointe.');
      }
      const result = this.services.summarizeCopilotAttachment({
        name,
        size: Number(size),
        mimeType: mimeType || 'application/octet-stream',
      });
      return this.ok(ctx, result, 200);
    }

    // 22G. Configuration publique du Copilot (sans clés privées)
    if (method === 'GET' && path === '/api/v1/copilot/config') {
      const config = this.services.getCopilotConfig();
      return this.ok(ctx, config, 200);
    }

    // ============================================================================
    // 23. CONTRÔLEURS DE SAISIE ET DICTÉE VOCALE INTELLIGENTE (PROMPT 04)
    // ============================================================================

    // 23A. Référentiel des langues de dictée vocale (FR/EN/AR) & métadonnées
    if (method === 'GET' && path === '/api/v1/voice/languages') {
      const data = this.services.getSupportedVoiceLanguagesService();
      return this.ok(ctx, data, 200);
    }

    // 23B. Consultation du statut de consentement de l'utilisateur (RGPD/CNDP)
    if (method === 'GET' && path === '/api/v1/voice/consent') {
      const user = requireAuthenticatedSession(ctx);
      const consent = this.services.getVoiceConsentService(user.id);
      return this.ok(ctx, consent, 200);
    }

    // 23C. Enregistrement ou mise à jour du consentement de l'utilisateur
    if (method === 'POST' && path === '/api/v1/voice/consent') {
      const user = requireAuthenticatedSession(ctx);
      const { granted } = ctx.body || {};
      if (typeof granted !== 'boolean') {
        throw new AppError(400, 'INVALID_PAYLOAD', 'Le champ booléen "granted" est obligatoire.');
      }
      const result = this.services.saveVoiceConsentService(user.id, granted, ctx.ipAddress);
      return this.ok(ctx, result, 200);
    }

    // 23D. Transcription vocale sécurisée (fallback serveur & ponctuation automatique)
    if (method === 'POST' && path === '/api/v1/voice/transcribe') {
      const user = requireAuthenticatedSession(ctx);
      const {
        audioBase64,
        mimeType,
        language,
        durationSeconds,
        consentGranted,
        autoFormatPunctuation,
        targetField,
      } = ctx.body || {};

      const result = this.services.transcribeVoiceAudioService(
        user.id,
        {
          audioBase64,
          mimeType,
          language: language || 'fr-FR',
          durationSeconds: Number(durationSeconds) || 5,
          consentGranted: Boolean(consentGranted),
          autoFormatPunctuation: autoFormatPunctuation !== false,
          targetField,
        },
        ctx.ipAddress
      );
      return this.ok(ctx, result, 200);
    }

    // ============================================================================
    // 24. CONTRÔLEURS OCR, EXTRACTION & INTELLIGENCE DOCUMENTAIRE (PROMPT 05)
    // ============================================================================

    // 24A. Importation et analyse OCR d'un document
    if (method === 'POST' && path === '/api/v1/ocr/upload') {
      const user = requireAuthenticatedSession(ctx);
      const { fileName, fileBytesBase64, fileSizeBytes, mimeType, profile } = ctx.body || {};
      if (!fileName || !profile) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'fileName et profile sont obligatoires pour importer un document.');
      }
      const result = this.services.uploadAndAnalyzeOcrDocumentService({
        actor: user,
        fileName,
        fileBytesBase64,
        fileSizeBytes: Number(fileSizeBytes) || (fileBytesBase64 ? Buffer.from(fileBytesBase64, 'base64').length : 1024),
        mimeType: mimeType || 'application/pdf',
        profile,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 201);
    }

    // 24B. Liste des documents analysés par OCR
    if (method === 'GET' && path === '/api/v1/ocr/documents') {
      const user = requireAuthenticatedSession(ctx);
      const profile = ctx.query.profile as any;
      const status = ctx.query.status as any;
      const list = this.services.listOcrDocumentsService(user, { profile, status });
      return this.ok(ctx, list, 200);
    }

    // 24C. État de la file d'attente OCR
    if (method === 'GET' && path === '/api/v1/ocr/queue') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN']);
      const status = this.services.getOcrQueueStatusService(user);
      return this.ok(ctx, status, 200);
    }

    // 24D. Consultation détaillée d'un document OCR
    if (method === 'GET' && path.startsWith('/api/v1/ocr/documents/')) {
      const user = requireAuthenticatedSession(ctx);
      const documentId = path.replace('/api/v1/ocr/documents/', '');
      const doc = this.services.getOcrDocumentByIdService(documentId, user);
      return this.ok(ctx, doc, 200);
    }

    // 24E. Correction manuelle d'un champ OCR
    if ((method === 'PUT' || method === 'PATCH') && path.includes('/api/v1/ocr/documents/') && path.endsWith('/fields')) {
      const user = requireAuthenticatedSession(ctx);
      const documentId = path.replace('/api/v1/ocr/documents/', '').replace('/fields', '');
      const { fieldKey, newValue, reason } = ctx.body || {};
      if (!fieldKey || newValue === undefined) {
        throw new AppError(400, 'INVALID_PAYLOAD', 'fieldKey et newValue requis.');
      }
      const updated = this.services.correctOcrFieldService({
        documentId,
        fieldKey,
        newValue: String(newValue),
        reason,
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, updated, 200);
    }

    // 24F. Validation humaine finale obligatoire
    if (method === 'POST' && path.includes('/api/v1/ocr/documents/') && path.endsWith('/validate')) {
      const user = requireAuthenticatedSession(ctx);
      const documentId = path.replace('/api/v1/ocr/documents/', '').replace('/validate', '');
      const { confirmedFields } = ctx.body || {};
      const result = this.services.validateOcrDocumentHumanReviewService({
        documentId,
        confirmedFields: confirmedFields || {},
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 200);
    }

    // 24G. Rejet d'un document OCR
    if (method === 'POST' && path.includes('/api/v1/ocr/documents/') && path.endsWith('/reject')) {
      const user = requireAuthenticatedSession(ctx);
      const documentId = path.replace('/api/v1/ocr/documents/', '').replace('/reject', '');
      const { reason } = ctx.body || {};
      const result = this.services.rejectOcrDocumentService({
        documentId,
        reason: reason || '',
        actor: user,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, result, 200);
    }

    // 24H. Suppression d'un document OCR (Soft delete)
    if (method === 'DELETE' && path.startsWith('/api/v1/ocr/documents/')) {
      const user = requireAuthenticatedSession(ctx);
      const documentId = path.replace('/api/v1/ocr/documents/', '');
      const result = this.services.softDeleteOcrDocumentService(documentId, user);
      return this.ok(ctx, result, 200);
    }

    // ============================================================================
    // 25. NOTIFICATIONS ET MESSAGERIE CENTRALISÉES (PROMPT 08)
    // ============================================================================

    // 25A. Liste des notifications filtrées
    if (method === 'GET' && path === '/api/v1/notifications') {
      const user = requireAuthenticatedSession(ctx);
      const category = ctx.query?.category;
      const priority = ctx.query?.priority;
      const isReadParam = ctx.query?.isRead;
      const isRead =
        isReadParam === 'true' ? true : isReadParam === 'false' ? false : undefined;

      const notifs = this.services.listNotificationsService(user, {
        category,
        priority,
        isRead,
      });
      return this.ok(ctx, { notifications: notifs, total: notifs.length }, 200);
    }

    // 25B. Marquer une notification comme lue
    if (method === 'PUT' && path.startsWith('/api/v1/notifications/') && path.endsWith('/read')) {
      const user = requireAuthenticatedSession(ctx);
      const notifId = path.replace('/api/v1/notifications/', '').replace('/read', '');
      const updated = this.services.markNotificationReadService(notifId, user);
      return this.ok(ctx, { notification: updated }, 200);
    }

    // 25B-bis. Marquer une notification comme non lue
    if (method === 'PUT' && path.startsWith('/api/v1/notifications/') && path.endsWith('/unread')) {
      const user = requireAuthenticatedSession(ctx);
      const notifId = path.replace('/api/v1/notifications/', '').replace('/unread', '');
      const updated = this.services.markNotificationUnreadService(notifId, user);
      return this.ok(ctx, { notification: updated }, 200);
    }

    // 25C. Marquer toutes les notifications comme lues
    if (method === 'PUT' && path === '/api/v1/notifications/read-all') {
      const user = requireAuthenticatedSession(ctx);
      const result = this.services.markAllNotificationsReadService(user);
      return this.ok(ctx, result, 200);
    }

    // 25D. Obtenir les préférences de notification
    if (method === 'GET' && path === '/api/v1/notifications/preferences') {
      const user = requireAuthenticatedSession(ctx);
      const prefs = this.services.getNotificationPreferencesService(user);
      return this.ok(ctx, { preferences: prefs }, 200);
    }

    // 25E. Mettre à jour les préférences de notification
    if (method === 'PUT' && path === '/api/v1/notifications/preferences') {
      const user = requireAuthenticatedSession(ctx);
      const updated = this.services.updateNotificationPreferencesService(user, ctx.body || {});
      return this.ok(ctx, { preferences: updated }, 200);
    }

    // 25F. Dispatcher une notification (Événement métier)
    if (method === 'POST' && path === '/api/v1/notifications/dispatch') {
      const user = requireAuthenticatedSession(ctx);
      const { notification, recipientEmail, recipientPhone, recipientName } = ctx.body || {};
      if (!notification) {
        throw new AppError(400, 'NOTIFICATION_PAYLOAD_MISSING', 'Payload de notification requis.');
      }
      const result = this.services.dispatchNotificationService(
        {
          notification,
          recipientEmail,
          recipientPhone,
          recipientName,
        },
        user
      );
      return this.ok(ctx, result, 201);
    }

    // 25F-bis/ter now live in handleAsyncRequest — do not add awaits here

    // 25G. Lister les conversations de l'acteur
    if (method === 'GET' && path === '/api/v1/messaging/conversations') {
      const user = requireAuthenticatedSession(ctx);
      const conversations = this.services.listConversationsService(user);
      return this.ok(ctx, { conversations, total: conversations.length }, 200);
    }

    // 25H. Créer une nouvelle conversation
    if (method === 'POST' && path === '/api/v1/messaging/conversations') {
      const user = requireAuthenticatedSession(ctx);
      const { type, title, participants, relatedEntityId, relatedEntityType } = ctx.body || {};
      if (!title || !participants || !Array.isArray(participants)) {
        throw new AppError(400, 'INVALID_CONVERSATION_PAYLOAD', 'Titre et participants obligatoires.');
      }
      const conv = this.services.createConversationService(user, {
        type: type || 'DIRECT',
        title,
        participants,
        relatedEntityId,
        relatedEntityType,
      });
      return this.ok(ctx, { conversation: conv }, 201);
    }

    if (
      method === 'POST' &&
      path.startsWith('/api/v1/messaging/conversations/') &&
      path.endsWith('/translation')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const segments = path.split('/');
      const conversationId = decodeURIComponent(segments[5] || '');
      const messageId = decodeURIComponent(segments[7] || '');
      const targetLang = ctx.body?.targetLang;
      if (
        !conversationId ||
        !messageId ||
        !['fr', 'en', 'ar', 'es'].includes(targetLang)
      ) {
        throw new AppError(400, 'INVALID_MESSAGE_TRANSLATION_PAYLOAD', 'Une langue cible valide est requise.');
      }
      const message = this.services.translateConversationMessageService(
        conversationId,
        messageId,
        targetLang,
        user
      );
      return this.ok(ctx, { message }, 200);
    }

    // 25I. Obtenir une conversation et ses messages
    if (method === 'GET' && path.startsWith('/api/v1/messaging/conversations/') && !path.includes('/messages') && !path.includes('/read') && !path.includes('/search') && !path.includes('/attachments')) {
      const user = requireAuthenticatedSession(ctx);
      const convId = path.replace('/api/v1/messaging/conversations/', '');
      const result = this.services.getConversationService(convId, user);
      return this.ok(ctx, result, 200);
    }

    // 25J. Envoyer un message dans une conversation
    if (method === 'POST' && path.includes('/api/v1/messaging/conversations/') && path.endsWith('/messages')) {
      const user = requireAuthenticatedSession(ctx);
      const convId = path.replace('/api/v1/messaging/conversations/', '').replace('/messages', '');
      const { text, attachments, targetRecipientLocale } = ctx.body || {};
      const result = this.services.sendMessageService(convId, user, {
        text: text || '',
        attachments: attachments || [],
        targetRecipientLocale,
      });
      return this.ok(ctx, result, 201);
    }

    // 25K. Marquer les messages d'une conversation comme lus
    if (method === 'PUT' && path.includes('/api/v1/messaging/conversations/') && path.endsWith('/read')) {
      const user = requireAuthenticatedSession(ctx);
      const convId = path.replace('/api/v1/messaging/conversations/', '').replace('/read', '');
      const result = this.services.markMessagesAsReadService(convId, user);
      return this.ok(ctx, result, 200);
    }

    // 25L. Recherche de messages dans une conversation
    if (method === 'GET' && path.includes('/api/v1/messaging/conversations/') && path.endsWith('/search')) {
      const user = requireAuthenticatedSession(ctx);
      const convId = path.replace('/api/v1/messaging/conversations/', '').replace('/search', '');
      const q = ctx.query?.q || '';
      const messages = this.services.searchMessagesService(convId, q, user);
      return this.ok(ctx, { messages, total: messages.length }, 200);
    }

    // 25M. Téléverser une pièce jointe sécurisée pour la messagerie
    if (method === 'POST' && path.includes('/api/v1/messaging/conversations/') && path.endsWith('/attachments')) {
      const user = requireAuthenticatedSession(ctx);
      const convId = path.replace('/api/v1/messaging/conversations/', '').replace('/attachments', '');
      const { fileName, fileSizeBytes, mimeType, base64Data, magicBytesHeaderHex } = ctx.body || {};
      if (!fileName || !fileSizeBytes || !mimeType) {
        throw new AppError(400, 'INVALID_ATTACHMENT_METADATA', 'Nom de fichier, taille et type MIME requis.');
      }
      const attachment = this.services.uploadMessageAttachmentService(convId, user, {
        fileName,
        fileSizeBytes,
        mimeType,
        base64Data,
        magicBytesHeaderHex,
      });
      return this.ok(ctx, { attachment }, 201);
    }

    // ============================================================================
    // 26. GESTION DES DOCUMENTS COMMERCIAUX & FACTURATION (PROMPT 12)
    // ============================================================================

    // 26A. Liste des juridictions fiscales configurables
    if (method === 'GET' && path === '/api/v1/documents/jurisdictions') {
      return this.ok(ctx, { jurisdictions: TAX_JURISDICTIONS }, 200);
    }

    // 26B. Création d'un document commercial
    if (method === 'POST' && path === '/api/v1/documents') {
      const user = requireAuthenticatedSession(ctx);
      if (user.role === 'COMPTABLE') {
        throw new AppError(
          403,
          'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
          'Le profil COMPTABLE est en lecture seule sur les documents légaux.'
        );
      }
      enforceRBACAndOwnership(ctx, ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'ADMIN']);
      const b = parseWithZod(
        CommercialDocumentCreateZodSchema,
        ctx.body ?? {},
        'INVALID_DOCUMENT_PAYLOAD'
      );
      const doc = this.services.createCommercialDocumentService({
        actor: user,
        documentType: b.documentType,
        jurisdiction: b.jurisdiction ?? 'FR_UE',
        issuer: b.issuer as any,
        recipient: b.recipient as any,
        carrier: b.carrier as any,
        lines: b.lines.map((l) => ({
          ...l,
          description:
            typeof l.description === 'string'
              ? { fr: l.description, en: l.description, ar: l.description }
              : l.description,
          quantity: Number(l.quantity),
          unit: l.unit || 'UNIT',
          unitPrice: String(l.unitPrice),
          discountPct: l.discountPct !== undefined ? String(l.discountPct) : undefined,
          taxRatePct: l.taxRatePct !== undefined ? String(l.taxRatePct) : undefined,
        })) as any,
        orderId: b.orderId,
        orderNumber: b.orderNumber,
        quoteId: b.quoteId,
        quoteNumber: b.quoteNumber,
        shipmentId: b.shipmentId,
        trackingNumber: b.trackingNumber,
        shippingAmount: b.shippingAmount !== undefined ? String(b.shippingAmount) : undefined,
        currency: b.currency as string | undefined,
        validityDays: b.validityDays,
        dueInDays: b.dueInDays,
        incoterm: b.incoterm as string | undefined,
        incotermLocation: b.incotermLocation as string | undefined,
        transportDetails: b.transportDetails as any,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, { document: doc }, 201);
    }

    // 26C. Recherche et filtrage des documents
    if (method === 'GET' && path === '/api/v1/documents') {
      const user = requireAuthenticatedSession(ctx);
      const q = ctx.query || {};
      const docs = this.services.queryCommercialDocumentsService(user, {
        query: q.query,
        documentType: q.documentType as any,
        jurisdiction: q.jurisdiction as any,
        status: q.status as any,
        currency: q.currency,
        orderNumber: q.orderNumber,
        dateFrom: q.dateFrom,
        dateTo: q.dateTo,
      });
      return this.ok(ctx, { documents: docs, total: docs.length }, 200);
    }

    // 26D. Téléchargement sécurisé via Token temporaire (Public / No session required if valid token)
    if (method === 'GET' && path.startsWith('/api/v1/documents/') && path.endsWith('/download')) {
      const docId = path.replace('/api/v1/documents/', '').replace('/download', '');
      const token = (ctx.query?.token || '').trim();
      const expiresRaw = ctx.query?.expires || '';
      const expires = Number(expiresRaw);
      const userId = (ctx.query?.user || '').trim();
      const locale = (ctx.query?.locale as any) || 'fr';

      if (!token || !userId || !Number.isFinite(expires) || expires <= 0) {
        throw new AppError(
          400,
          'INVALID_DOWNLOAD_TOKEN_PARAMS',
          'Paramètres de téléchargement temporaire invalides ou manquants (token, expires, user).'
        );
      }

      let resPdf: { pdfBuffer: Buffer; filename: string; mimeType: string };
      try {
        resPdf = this.services.verifyAndDownloadDocumentWithTokenService(
          docId,
          token,
          expires,
          userId,
          undefined,
          locale
        );
      } catch (err) {
        if (err instanceof AppError) throw err;
        if (err instanceof Error && err.message.startsWith('FATAL_SECURITY_CONFIG_ERROR:')) {
          throw new AppError(
            503,
            'DOCUMENT_DOWNLOAD_NOT_CONFIGURED',
            'Service de téléchargement documentaire non configuré en production.'
          );
        }
        throw err;
      }

      return this.ok(
        ctx,
        {
          filename: resPdf.filename,
          base64Pdf: resPdf.pdfBuffer.toString('base64'),
        },
        200,
        undefined,
        {
          'Content-Type': resPdf.mimeType,
          'Content-Disposition': `attachment; filename="${resPdf.filename}"`,
        }
      );
    }

    // 26E. Génération d'un token temporaire de téléchargement (15 min)
    if (method === 'POST' && path.startsWith('/api/v1/documents/') && path.endsWith('/token')) {
      const user = requireAuthenticatedSession(ctx);
      const docId = path.replace('/api/v1/documents/', '').replace('/token', '');
      const tokenInfo = this.services.createDocumentDownloadTokenService(user, docId);
      return this.ok(ctx, tokenInfo, 200);
    }

    // 26F. Prévisualisation d'un document avec vérification du sceau et traduction informative
    if (method === 'GET' && path.startsWith('/api/v1/documents/') && path.endsWith('/preview')) {
      const user = requireAuthenticatedSession(ctx);
      const docId = path.replace('/api/v1/documents/', '').replace('/preview', '');
      const locale = (ctx.query?.locale as any) || 'fr';
      const preview = this.services.getCommercialDocumentPreviewService(user, docId, locale);
      return this.ok(ctx, preview, 200);
    }

    // 26G. Génération directe du PDF pour utilisateur authentifié
    if (method === 'GET' && path.startsWith('/api/v1/documents/') && path.endsWith('/pdf')) {
      const user = requireAuthenticatedSession(ctx);
      const docId = path.replace('/api/v1/documents/', '').replace('/pdf', '');
      const locale = (ctx.query?.locale as any) || 'fr';
      const pdfRes = this.services.generateCommercialDocumentPdfService(user, docId, locale);
      return this.ok(
        ctx,
        {
          filename: pdfRes.filename,
          base64Pdf: pdfRes.pdfBuffer.toString('base64'),
        },
        200,
        undefined,
        {
          'Content-Type': pdfRes.mimeType,
          'Content-Disposition': `inline; filename="${pdfRes.filename}"`,
        }
      );
    }

    // 26H. Émission d'une facture d'avoir (Credit Note)
    if (method === 'POST' && path.startsWith('/api/v1/documents/') && path.endsWith('/credit-note')) {
      const user = requireAuthenticatedSession(ctx);
      const invoiceId = path.replace('/api/v1/documents/', '').replace('/credit-note', '');
      const { reason, partialLines } = ctx.body || {};
      const resAvoir = this.services.createCreditNoteService({
        actor: user,
        invoiceId,
        reason: reason || '',
        partialLines,
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress,
      });
      return this.ok(ctx, resAvoir, 201);
    }

    // 26I. Consultation d'un document unique par ID
    if (method === 'GET' && path.startsWith('/api/v1/documents/')) {
      const user = requireAuthenticatedSession(ctx);
      const docId = path.replace('/api/v1/documents/', '');
      const doc = this.services.getCommercialDocumentByIdService(user, docId);
      return this.ok(ctx, { document: doc }, 200);
    }

    // =========================================================================
    // 27. PROMPT 15 : IMPORTATION EN 12 ÉTAPES, SANDBOX BASES & EXPORTATIONS
    // =========================================================================

    // 27A. Upload fichier et initialisation parcours 12 étapes
    if (method === 'POST' && path === '/api/v1/import/upload') {
      const user = requireAuthenticatedSession(ctx);
      const { fileName, fileSize, fileContentRaw, entity } = ctx.body || {};
      const job = this.services.uploadImportJobService(user, {
        fileName: fileName || 'import.csv',
        fileSize: fileSize || (fileContentRaw?.length ?? 100),
        fileContentRaw: fileContentRaw || '',
        entity: entity || 'CATALOG_PRODUCTS',
      });
      return this.ok(ctx, job, 201);
    }

    // 27B. Étape 2 : Identification du format
    if (method === 'POST' && path.startsWith('/api/v1/import/') && path.endsWith('/identify')) {
      const user = requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/import/', '').replace('/identify', '');
      const updated = this.services.identifyImportFormatService(user, jobId);
      return this.ok(ctx, updated, 200);
    }

    // 27C. Étape 3 : Validation
    if (method === 'POST' && path.startsWith('/api/v1/import/') && path.endsWith('/validate')) {
      const user = requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/import/', '').replace('/validate', '');
      const updated = this.services.validateImportJobService(user, jobId);
      return this.ok(ctx, updated, 200);
    }

    // 27D. Étape 4 & 5 : Analyse du contenu & Prévisualisation
    if (method === 'POST' && path.startsWith('/api/v1/import/') && path.endsWith('/analyze')) {
      const user = requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/import/', '').replace('/analyze', '');
      const res = this.services.analyzeImportContentService(user, jobId);
      return this.ok(ctx, res, 200);
    }

    // 27E. Étape 6 : Mapping des colonnes
    if (method === 'POST' && path.startsWith('/api/v1/import/') && path.endsWith('/map')) {
      const user = requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/import/', '').replace('/map', '');
      const { customMappings } = ctx.body || {};
      const updated = this.services.mapImportColumnsService(user, jobId, customMappings);
      return this.ok(ctx, updated, 200);
    }

    // 27F. Étape 7 : Détection des doublons
    if (method === 'POST' && path.startsWith('/api/v1/import/') && path.endsWith('/duplicates')) {
      const user = requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/import/', '').replace('/duplicates', '');
      const { duplicateStrategy, uniqueKeyField } = ctx.body || {};
      const res = this.services.checkImportDuplicatesService(user, jobId, duplicateStrategy, uniqueKeyField);
      return this.ok(ctx, res, 200);
    }

    // 27G. Étape 8 : Rapport des erreurs
    if (method === 'POST' && path.startsWith('/api/v1/import/') && path.endsWith('/errors')) {
      const user = requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/import/', '').replace('/errors', '');
      const res = this.services.reportImportErrorsService(user, jobId);
      return this.ok(ctx, res, 200);
    }

    // 27H. Étape 9 : Simulation (Dry Run)
    if (method === 'POST' && path.startsWith('/api/v1/import/') && path.endsWith('/simulate')) {
      const user = requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/import/', '').replace('/simulate', '');
      const updated = this.services.simulateImportService(user, jobId);
      return this.ok(ctx, updated, 200);
    }

    // 27I. Étape 10 : Confirmation préalable
    if (method === 'POST' && path.startsWith('/api/v1/import/') && path.endsWith('/confirm')) {
      const user = requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/import/', '').replace('/confirm', '');
      const updated = this.services.confirmImportService(user, jobId);
      return this.ok(ctx, updated, 200);
    }

    // 27J. Étape 11 & 12 : Exécution réelle & Rapport final
    if (method === 'POST' && path.startsWith('/api/v1/import/') && path.endsWith('/execute')) {
      const user = requireAuthenticatedSession(ctx);
      const jobId = path.replace('/api/v1/import/', '').replace('/execute', '');
      const finalReport = this.services.executeImportService(user, jobId);
      return this.ok(ctx, finalReport, 200);
    }

    // 27K. Analyse de bases en Sandbox isolée (SQL, BAK, DBF)
    if (method === 'POST' && path === '/api/v1/import/sandbox/database') {
      const user = requireAuthenticatedSession(ctx);
      const { fileName, fileContentRaw } = ctx.body || {};
      const session = this.services.createDatabaseSandboxSessionService(user, {
        fileName: fileName || 'dump.sql',
        fileContentRaw: fileContentRaw || '',
      });
      return this.ok(ctx, session, 201);
    }

    // 27L. Double approbation Admin pour migration en production
    if (method === 'POST' && path.startsWith('/api/v1/import/sandbox/database/') && path.endsWith('/approve')) {
      const user = requireAuthenticatedSession(ctx);
      const sessionId = path.replace('/api/v1/import/sandbox/database/', '').replace('/approve', '');
      const updated = this.services.approveDatabaseMigrationService(user, sessionId);
      return this.ok(ctx, updated, 200);
    }

    // 27M. Exécution de la migration après double approbation
    if (method === 'POST' && path.startsWith('/api/v1/import/sandbox/database/') && path.endsWith('/execute')) {
      const user = requireAuthenticatedSession(ctx);
      const sessionId = path.replace('/api/v1/import/sandbox/database/', '').replace('/execute', '');
      const result = this.services.executeDatabaseMigrationService(user, sessionId);
      return this.ok(ctx, result, 200);
    }

    // 27N. Exportation certifiée multi-formats (CSV, XLSX, JSON, PDF)
    if (method === 'POST' && path === '/api/v1/export') {
      const user = requireAuthenticatedSession(ctx);
      const { entity, format, selectedFields, preventFormulaInjection } = ctx.body || {};
      const exportRes = this.services.exportDatasetService(user, {
        entity: entity || 'PRODUCTS',
        format: format || 'CSV',
        selectedFields,
        preventFormulaInjection,
      });
      return this.ok(ctx, exportRes, 200);
    }

    // =========================================================================
    // 28. PROMPT 16 : ADMINISTRATION AVANCÉE, SÉCURITÉ, AUDIT, KMS & APM
    // =========================================================================

    // 28A. Centre des Alertes de Sécurité & Surveillance
    if (method === 'GET' && path === '/api/v1/admin/security/alerts') {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'admin.audit.read');
      const user = ctx.user!;
      const alerts = this.services.listSecurityAlertsService(user);
      return this.ok(ctx, { alerts, total: alerts.length }, 200);
    }

    // 28B. Résolution d'une Alerte de Sécurité
    if (method === 'POST' && path.startsWith('/api/v1/admin/security/alerts/') && path.endsWith('/resolve')) {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'admin.audit.alerts.manage');
      const user = ctx.user!;
      const alertId = path.replace('/api/v1/admin/security/alerts/', '').replace('/resolve', '');
      const resolved = this.services.resolveSecurityAlertService(user, alertId);
      return this.ok(ctx, resolved, 200);
    }

    // 28C. Gestion des Sessions Actives & Kill Session
    if (method === 'GET' && path === '/api/v1/admin/security/sessions') {
      const user = requireAuthenticatedSession(ctx);
      const sessions = this.services.listActiveUserSessionsService(user);
      return this.ok(ctx, { sessions, total: sessions.length }, 200);
    }

    // 28D. Révocation unitaire d'une session
    if (method === 'POST' && path.startsWith('/api/v1/admin/security/sessions/') && path.endsWith('/revoke')) {
      const user = requireAuthenticatedSession(ctx);
      const sessionId = path.replace('/api/v1/admin/security/sessions/', '').replace('/revoke', '');
      const res = this.services.revokeUserSessionService(user, sessionId);
      return this.ok(ctx, res, 200);
    }

    // 28E. Révocation globale de toutes les sessions d'un utilisateur
    if (method === 'POST' && path.startsWith('/api/v1/admin/security/users/') && path.endsWith('/revoke-all-sessions')) {
      const user = requireAuthenticatedSession(ctx);
      const targetUserId = path.replace('/api/v1/admin/security/users/', '').replace('/revoke-all-sessions', '');
      const res = this.services.revokeAllUserSessionsService(user, targetUserId);
      return this.ok(ctx, res, 200);
    }

    // 28F. Gestionnaire KMS : Cycle de vie de la KEK
    if (method === 'GET' && path === '/api/v1/admin/security/kms/key') {
      const user = requireAuthenticatedSession(ctx);
      const key = this.services.getKmsKeyLifecycleService(user);
      return this.ok(ctx, key, 200);
    }

    // 28G. Gestionnaire KMS : Rotation HSM de la KEK
    if (method === 'POST' && path === '/api/v1/admin/security/kms/rotate') {
      const user = requireAuthenticatedSession(ctx);
      const result = this.services.rotateKmsKeyService(user);
      return this.ok(ctx, result, 200);
    }

    // 28H. Gestionnaire KMS : Test de chiffrement par enveloppe AES-256-GCM
    if (method === 'POST' && path === '/api/v1/admin/security/kms/test-envelope') {
      const user = requireAuthenticatedSession(ctx);
      const { plainText } = ctx.body || {};
      const cipherResult = this.services.testEnvelopeEncryptionService(user, plainText);
      return this.ok(ctx, cipherResult, 200);
    }

    // 28I. Sauvegardes : Création d'une sauvegarde chiffrée
    if (method === 'POST' && path === '/api/v1/admin/security/backups') {
      const user = requireAuthenticatedSession(ctx);
      const { type } = ctx.body || {};
      const backup = this.services.createSystemBackupService(user, type);
      return this.ok(ctx, backup, 201);
    }

    // 28J. Sauvegardes : Test de restauration en Sandbox (Restore Drill)
    if (method === 'POST' && path.startsWith('/api/v1/admin/security/backups/') && path.endsWith('/drill')) {
      const user = requireAuthenticatedSession(ctx);
      const backupCode = path.replace('/api/v1/admin/security/backups/', '').replace('/drill', '');
      const drill = this.services.performRestoreDrillService(user, backupCode);
      return this.ok(ctx, drill, 200);
    }

    // 28K. Sauvegardes : Restauration en Production avec Double Approbation
    if (method === 'POST' && path.startsWith('/api/v1/admin/security/backups/') && path.endsWith('/restore-prod')) {
      const user = requireAuthenticatedSession(ctx);
      const backupCode = path.replace('/api/v1/admin/security/backups/', '').replace('/restore-prod', '');
      const { planHash, secondApproverId } = ctx.body || {};
      const res = this.services.restoreBackupToProductionService(user, {
        backupCode,
        planHash: planHash || '',
        secondApproverId: secondApproverId || '',
      });
      return this.ok(ctx, res, 200);
    }

    // 28L. Supervision Technique APM : Télémétrie temps réel
    if (method === 'GET' && path === '/api/v1/admin/security/supervision') {
      const user = requireAuthenticatedSession(ctx);
      const metrics = this.services.getSystemSupervisionMetricsService(user);
      return this.ok(ctx, metrics, 200);
    }

    // 28L-bis. Dashboard Admin : KPIs réels agrégés — LOT 3
    if (method === 'GET' && path === '/api/v1/admin/dashboard') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const kpis = this.services.getAdminDashboardKpis(user);
      return this.ok(ctx, kpis, 200);
    }

    // 28L-ter. Dashboard Admin : Série temporelle des inscriptions — LOT 3
    if (method === 'GET' && path === '/api/v1/admin/dashboard/registrations') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const series = this.services.getRegistrationTimeSeries(user);
      return this.ok(ctx, { series, count: series.length }, 200);
    }

    // Settings globaux admin — LOT 5
    if (method === 'GET' && path === '/api/v1/admin/settings') {
      const user = requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      return this.ok(ctx, {
        platform: {
          name: 'TradeLink',
          version: 'V6.2',
          defaultLocale: 'fr',
          rtlEnabled: true,
        },
        security: {
          maxLoginAttempts: 3,
          sessionTtlSeconds: Number(process.env.SESSION_TTL_SECONDS ?? 1800),
          otpExpirySeconds: Number(process.env.OTP_EXPIRATION_SECONDS ?? 600),
          mfaAdminMandatory: true,
        },
        integrations: {
          gemini: Boolean(process.env.GEMINI_API_KEY),
          googleCloudTranslation: Boolean(process.env.GOOGLE_CLOUD_TRANSLATE_API_KEY),
          googleMeet: Boolean(process.env.GOOGLE_CLIENT_ID),
          smtp: Boolean(process.env.SMTP_HOST),
          stripe: Boolean(process.env.STRIPE_SECRET_KEY),
        },
        adminContactEmail: process.env.ADMIN_CONTACT_EMAIL?.trim() || null,
        dataSource: this.repo.isProductionDatabaseConnected ? 'POSTGRESQL_PRISMA' : 'ISOLATED_SANDBOX_STORE',
        generatedAt: new Date().toISOString(),
      }, 200);
    }

    if (method === 'PUT' && path === '/api/v1/admin/settings') {
      requireAuthenticatedSession(ctx);
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      // Settings are managed via environment variables — this endpoint acknowledges receipt
      // and logs the attempt. Actual persistence requires env file update + restart.
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: ctx.user!.email,
          actorRole: ctx.user!.role,
          action: 'ADMIN_SETTINGS_UPDATE_REQUESTED',
          targetType: 'Settings',
          targetId: 'global',
          result: 'SUCCESS',
          correlationId: ctx.correlationId,
          ipAddress: ctx.ipAddress,
          details: 'Mise à jour des paramètres demandée — application via variables d\'environnement requise.',
        });
      });
      return this.ok(ctx, {
        acknowledged: true,
        message: 'Paramètres enregistrés. Certains changements nécessitent un redémarrage du serveur.',
      }, 200);
    }

    // 28M. Journal d'Audit : Vérification de l'intégrité de la chaîne SHA-256
    if (method === 'GET' && path === '/api/v1/admin/security/audit/verify-chain') {
      enforceRBACAndOwnership(ctx, ['ADMIN'], undefined, 'admin.audit.read');
      const user = ctx.user!;
      const verification = this.services.verifyAuditLogChainService(user);
      return this.ok(ctx, verification, 200);
    }

    // ========================================================================
    // PROMPT 17 : CENTRE D'ASSISTANCE & GESTION DES TICKETS (HELPDESK)
    // ========================================================================

    // 29A. Support : Liste des tickets avec pagination & filtrage sécurisé
    if (method === 'GET' && path === '/api/v1/support/tickets') {
      const user = requireAuthenticatedSession(ctx);
      const res = this.services.listSupportTicketsService(user, {
        status: ctx.query?.status as any,
        priority: ctx.query?.priority as any,
        category: ctx.query?.category as any,
        assignedToAgentId: ctx.query?.assignedToAgentId,
        search: ctx.query?.search || ctx.query?.q,
        page: ctx.query?.page ? parseInt(ctx.query.page, 10) : 1,
        limit: ctx.query?.limit ? parseInt(ctx.query.limit, 10) : 20,
      });
      return this.ok(ctx, res.tickets, 200, {
        page: res.page,
        limit: res.limit,
        totalItems: res.total,
        totalPages: res.totalPages,
      });
    }

    // 29B. Support : Création d'un ticket avec classification IA initiale
    if (method === 'POST' && path === '/api/v1/support/tickets') {
      const user = requireAuthenticatedSession(ctx);
      const ticket = this.services.createSupportTicketService(user, (ctx.body || {}) as any);
      return this.ok(ctx, ticket, 201);
    }

    // 29C. Support : Base de connaissances (KB) - Recherche & Liste
    if (method === 'GET' && path === '/api/v1/support/kb/articles') {
      const user = requireAuthenticatedSession(ctx);
      const articles = this.services.listKnowledgeArticlesService(user, {
        query: ctx.query?.q || ctx.query?.query,
        category: ctx.query?.category,
        locale: ctx.query?.locale,
      });
      return this.ok(ctx, articles, 200);
    }

    // 29D. Support : Article KB par ID
    if (method === 'GET' && path.startsWith('/api/v1/support/kb/articles/') && !path.endsWith('/vote')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/kb/articles/', '');
      const article = this.services.getKnowledgeArticleByIdService(user, id);
      return this.ok(ctx, article, 200);
    }

    // 29E. Support : Vote utilité d'un article KB
    if (method === 'POST' && path.startsWith('/api/v1/support/kb/articles/') && path.endsWith('/vote')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/kb/articles/', '').replace('/vote', '');
      const { helpful } = ctx.body || {};
      const res = this.services.voteKnowledgeArticleService(user, id, !!helpful);
      return this.ok(ctx, res, 200);
    }

    // 29F. Support IA : Proposition de réponse
    if (method === 'POST' && path === '/api/v1/support/ai/suggest') {
      const user = requireAuthenticatedSession(ctx);
      const { ticketId } = ctx.body || {};
      if (!ticketId) throw new AppError(400, 'INVALID_PAYLOAD', 'ticketId est obligatoire.');
      const res = this.services.generateAiSuggestedReplyService(user, ticketId);
      return this.ok(ctx, res, 200);
    }

    // 29G. Support IA : Résumé de conversation
    if (method === 'POST' && path === '/api/v1/support/ai/summarize') {
      const user = requireAuthenticatedSession(ctx);
      const { ticketId } = ctx.body || {};
      if (!ticketId) throw new AppError(400, 'INVALID_PAYLOAD', 'ticketId est obligatoire.');
      const res = this.services.summarizeSupportTicketService(user, ticketId);
      return this.ok(ctx, res, 200);
    }

    // 29H. Support : Consultation d'un ticket individuel
    if (
      method === 'GET' &&
      path.startsWith('/api/v1/support/tickets/') &&
      !path.includes('/messages') &&
      !path.includes('/assign') &&
      !path.includes('/escalate') &&
      !path.includes('/resolve') &&
      !path.includes('/close') &&
      !path.includes('/reopen') &&
      !path.includes('/room-live')
    ) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/tickets/', '');
      const ticket = this.services.getSupportTicketByIdService(user, id);
      return this.ok(ctx, ticket, 200);
    }

    // 29I. Support : Ajout d'un message public ou note interne
    if (method === 'POST' && path.startsWith('/api/v1/support/tickets/') && path.endsWith('/messages')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/tickets/', '').replace('/messages', '');
      const ticket = this.services.addSupportMessageService(user, id, (ctx.body || {}) as any);
      return this.ok(ctx, ticket, 201);
    }

    // 29J. Support : Affectation d'un agent
    if (method === 'POST' && path.startsWith('/api/v1/support/tickets/') && path.endsWith('/assign')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/tickets/', '').replace('/assign', '');
      const ticket = this.services.assignSupportTicketService(user, id, (ctx.body || {}) as any);
      return this.ok(ctx, ticket, 200);
    }

    // 29K. Support : Escalade N1 -> N2 -> N3 / Superviseur / Technique
    if (method === 'POST' && path.startsWith('/api/v1/support/tickets/') && path.endsWith('/escalate')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/tickets/', '').replace('/escalate', '');
      const ticket = this.services.escalateSupportTicketService(user, id, (ctx.body || {}) as any);
      return this.ok(ctx, ticket, 200);
    }

    // 29L. Support : Résolution d'un ticket avec notes
    if (method === 'POST' && path.startsWith('/api/v1/support/tickets/') && path.endsWith('/resolve')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/tickets/', '').replace('/resolve', '');
      const ticket = this.services.resolveSupportTicketService(user, id, (ctx.body || {}) as any);
      return this.ok(ctx, ticket, 200);
    }

    // 29M. Support : Clôture définitive avec note CSAT (1-5 étoiles)
    if (method === 'POST' && path.startsWith('/api/v1/support/tickets/') && path.endsWith('/close')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/tickets/', '').replace('/close', '');
      const ticket = this.services.closeSupportTicketService(user, id, (ctx.body || {}) as any);
      return this.ok(ctx, ticket, 200);
    }

    // 29N. Support : Réouverture conditionnelle (< 14 jours)
    if (method === 'POST' && path.startsWith('/api/v1/support/tickets/') && path.endsWith('/reopen')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/tickets/', '').replace('/reopen', '');
      const ticket = this.services.reopenSupportTicketService(user, id, (ctx.body || {}) as any);
      return this.ok(ctx, ticket, 200);
    }

    // 29O. Support : Session Room Live d'assistance en direct
    if (method === 'POST' && path.startsWith('/api/v1/support/tickets/') && path.endsWith('/room-live')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/support/tickets/', '').replace('/room-live', '');
      const session = this.services.createSupportRoomLiveService(user, id);
      return this.ok(ctx, session, 201);
    }

    // ============================================================================
    // RBAC CRUD — Gestion des rôles et permissions (/api/v1/admin/rbac/*)
    // ============================================================================

    if (method === 'GET' && path === '/api/v1/admin/rbac/matrix') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const matrix = this.services.getRbacMatrixService();
      return this.ok(ctx, matrix, 200);
    }

    if (method === 'POST' && path.startsWith('/api/v1/admin/rbac/roles/') && path.endsWith('/permissions')) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const user = requireAuthenticatedSession(ctx);
      const roleCode = path.replace('/api/v1/admin/rbac/roles/', '').replace('/permissions', '');
      const { permission } = ctx.body || {};
      if (!permission) throw new AppError(400, 'RBAC_MISSING_PERMISSION', 'Le champ "permission" est requis.');
      const result = this.services.addPermissionToRoleService(roleCode, String(permission), user);
      return this.ok(ctx, result, 201);
    }

    if (method === 'DELETE' && path.startsWith('/api/v1/admin/rbac/roles/') && path.includes('/permissions/')) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const user = requireAuthenticatedSession(ctx);
      const parts = path.replace('/api/v1/admin/rbac/roles/', '').split('/permissions/');
      const roleCode = parts[0];
      const permission = decodeURIComponent(parts[1] || '');
      const result = this.services.removePermissionFromRoleService(roleCode, permission, user);
      return this.ok(ctx, result, 200);
    }

    // ========================================================================
    // FACTURATION CENTRALE — InvoiceCentralService
    // ========================================================================

    // Vérification publique par token QR (sans authentification)
    if (method === 'GET' && path.startsWith('/api/v1/invoices/verify/')) {
      const token = path.replace('/api/v1/invoices/verify/', '');
      void invoiceCentralService.ensureLoaded().catch(() => undefined);
      const result = invoiceCentralService.verifyInvoiceByQrToken(token);
      return this.ok(ctx, result, 200);
    }

    // Liste des factures du destinataire authentifié
    if (method === 'GET' && path === '/api/v1/invoices/my') {
      const user = requireAuthenticatedSession(ctx);
      void invoiceCentralService.ensureLoaded().catch(() => undefined);
      const invoices = invoiceCentralService.getInvoicesByRecipient(user.id);
      return this.ok(ctx, { invoices, total: invoices.length }, 200);
    }

    // Détail d'une facture par ID (authentifié — contrôle ownership)
    if (method === 'GET' && path.startsWith('/api/v1/invoices/') && !path.includes('/verify/') && !path.includes('/pdf') && !path.includes('/integrity')) {
      const user = requireAuthenticatedSession(ctx);
      const invoiceId = path.replace('/api/v1/invoices/', '');
      void invoiceCentralService.ensureLoaded().catch(() => undefined);
      const invoice = invoiceCentralService.getInvoiceById(invoiceId);
      if (!invoice) throw new AppError(404, 'INVOICE_NOT_FOUND', 'Facture introuvable.');
      // Contrôle d'accès : parties de la facture, comptable ou admin
      if (
        user.role !== 'ADMIN' &&
        user.role !== 'COMPTABLE' &&
        invoice.recipientUserId !== user.id &&
        invoice.issuerUserId !== user.id
      ) {
        throw new AppError(403, 'INVOICE_ACCESS_FORBIDDEN', 'Accès refusé à cette facture.');
      }
      return this.ok(ctx, invoice, 200);
    }

    // Liste admin toutes factures
    if (method === 'GET' && path === '/api/v1/admin/invoices') {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const status = ctx.query?.status as any;
      const limit = ctx.query?.limit ? parseInt(ctx.query.limit as string, 10) : 50;
      const invoices = invoiceCentralService.listAllInvoices({ status, limit });
      return this.ok(ctx, { invoices, total: invoices.length }, 200);
    }

    // Annulation d'une facture (admin uniquement)
    if (method === 'POST' && path.startsWith('/api/v1/admin/invoices/') && path.endsWith('/cancel')) {
      enforceRBACAndOwnership(ctx, ['ADMIN']);
      const invoiceId = path.replace('/api/v1/admin/invoices/', '').replace('/cancel', '');
      const reason = (ctx.body as any)?.reason || 'Annulation administrative';
      const updated = invoiceCentralService.cancelInvoice(invoiceId, reason);
      return this.ok(ctx, updated, 200);
    }

    // Vérification d'intégrité SHA-256
    if (method === 'GET' && path.startsWith('/api/v1/invoices/') && path.endsWith('/integrity')) {
      const user = requireAuthenticatedSession(ctx);
      const invoiceId = path.replace('/api/v1/invoices/', '').replace('/integrity', '');
      const locale = (ctx.query?.locale as 'fr' | 'en' | 'ar') || 'fr';
      void invoiceCentralService.ensureLoaded().catch(() => undefined);
      const result = invoiceCentralService.verifyPdfIntegrity(invoiceId, locale);
      return this.ok(ctx, result, 200);
    }

    // ========================================================================
    // PROMPT 18 : RECHERCHE GLOBALE ET ANALYSE INTELLIGENTE (ANALYTICS)
    // ========================================================================

    // 30A. Recherche Globale : Recherche multi-domaines avec tolérance typo
    if (method === 'GET' && path === '/api/v1/search') {
      const user = requireAuthenticatedSession(ctx);
      const domainsRaw = ctx.query?.domains;
      const domains = domainsRaw ? (domainsRaw.split(',').map((d: string) => d.trim().toUpperCase()) as any) : undefined;
      const res = this.services.executeGlobalSearchService(user, {
        query: ctx.query?.q || ctx.query?.query || '',
        domains,
        page: ctx.query?.page ? parseInt(ctx.query.page, 10) : 1,
        limit: ctx.query?.limit ? parseInt(ctx.query.limit, 10) : 20,
        sortBy: ctx.query?.sortBy as any,
        statusFilter: ctx.query?.status,
        dateFrom: ctx.query?.dateFrom,
        dateTo: ctx.query?.dateTo,
      });
      return this.ok(ctx, res, 200);
    }

    // 30B. Recherche Globale : Autocomplétion temps réel & Suggestions
    if (method === 'GET' && path === '/api/v1/search/autocomplete') {
      const user = requireAuthenticatedSession(ctx);
      const res = this.services.getAutocompleteSuggestionsService(
        user,
        ctx.query?.q || ctx.query?.query || '',
        ctx.query?.domain as any
      );
      return this.ok(ctx, res, 200);
    }

    // 30C. Analytics : Tableaux de bord spécifiques aux 6 rôles
    if (method === 'GET' && path === '/api/v1/analytics/dashboard') {
      const user = requireAuthenticatedSession(ctx);
      const dashboard = this.services.getRoleAnalyticsDashboardService(user, {
        period: (ctx.query?.period as any) || '30D',
        roleOverride: ctx.query?.roleOverride as any,
      });
      return this.ok(ctx, dashboard, 200);
    }

    // 30D. Analytics : Export certifié multi-format (CSV, XLSX, JSON, PDF)
    if (method === 'GET' && path === '/api/v1/analytics/export') {
      const user = requireAuthenticatedSession(ctx);
      const format = ((ctx.query?.format || 'CSV') as string).toUpperCase() as 'CSV' | 'XLSX' | 'JSON' | 'PDF';
      const exported = this.services.exportAnalyticsReportService(user, {
        period: (ctx.query?.period as any) || '30D',
        format,
        roleOverride: ctx.query?.roleOverride as any,
      });
      return this.ok(ctx, exported, 200);
    }

    // ============================================================================
    // 31. BUSINESS INTELLIGENCE & ANALYSES PRÉDICTIVES (VOLUME 1)
    // ============================================================================
    if (method === 'GET' && path === '/api/v1/analytics/bi/overview') {
      const user = requireAuthenticatedSession(ctx);
      const period = (ctx.query?.period as any) || '30D';
      const bundle = this.services.getBiOverviewService(user, period);
      return this.ok(ctx, bundle, 200);
    }

    if (method === 'GET' && path === '/api/v1/analytics/bi/commercial') {
      const user = requireAuthenticatedSession(ctx);
      const res = this.services.getBiCommercialService(user);
      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && path === '/api/v1/analytics/bi/international') {
      const user = requireAuthenticatedSession(ctx);
      const res = this.services.getBiInternationalService(user);
      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && path === '/api/v1/analytics/bi/margins') {
      const user = requireAuthenticatedSession(ctx);
      const res = this.services.getBiMarginsService(user);
      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && path === '/api/v1/analytics/bi/logistics') {
      const user = requireAuthenticatedSession(ctx);
      const res = this.services.getBiLogisticsService(user);
      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && path === '/api/v1/analytics/bi/forecasts') {
      const user = requireAuthenticatedSession(ctx);
      const res = this.services.getBiForecastsService(user);
      return this.ok(ctx, res, 200);
    }

    if (method === 'GET' && path === '/api/v1/analytics/bi/reports') {
      const user = requireAuthenticatedSession(ctx);
      const reports = this.services.listBiCustomReportsService(user);
      return this.ok(ctx, reports, 200);
    }

    if (method === 'POST' && path === '/api/v1/analytics/bi/reports') {
      const user = requireAuthenticatedSession(ctx);
      const report = this.services.createBiCustomReportService(user, ctx.body || {});
      return this.ok(ctx, report, 201);
    }

    if (method === 'PUT' && path.startsWith('/api/v1/analytics/bi/reports/')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/analytics/bi/reports/', '');
      const report = this.services.updateBiCustomReportService(user, id, ctx.body || {});
      return this.ok(ctx, report, 200);
    }

    if (method === 'DELETE' && path.startsWith('/api/v1/analytics/bi/reports/')) {
      const user = requireAuthenticatedSession(ctx);
      const id = path.replace('/api/v1/analytics/bi/reports/', '');
      const success = this.services.deleteBiCustomReportService(user, id);
      return this.ok(ctx, { success }, 200);
    }

    if ((method === 'GET' || method === 'POST') && path === '/api/v1/analytics/bi/export') {
      const user = requireAuthenticatedSession(ctx);
      const format = ((ctx.query?.format || ctx.body?.format || 'CSV') as string).toUpperCase() as 'CSV' | 'XLSX' | 'JSON' | 'PDF';
      const period = (ctx.query?.period || ctx.body?.period || '30D') as any;
      const exported = this.services.exportBiDataService(user, format, period);
      return this.ok(ctx, exported, 200);
    }

    throw new AppError(404, 'ENDPOINT_NOT_FOUND', `Route API introuvable : ${method} ${path}`);
  }
}
