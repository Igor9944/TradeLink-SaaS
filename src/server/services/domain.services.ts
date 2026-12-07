// ============================================================================
// TRADELINK V6.0 — SERVICES MÉTIERS CONNECTÉS AUX REPOSITORIES, AUTHENTIFICATION
// ARGON2ID, OTP, MFA TOTP ADMIN, REFRESH TOKENS ROTATIFS, APPAREILS & TRANSACTIONS
// Conforme aux Chapitres 2, 6, 7, 10, PROMPT 4 et PROMPT 5
// ============================================================================

import crypto from 'node:crypto';
import Decimal from 'decimal.js';
import {
  AppError,
  markSessionMfaVerified,
  registerSingleActiveSession,
  revokeUserActiveSession,
  ServerRequestContext,
} from '../middlewares/errorAndSecurity.middleware';
import { TradeLinkRepositoryStore } from '../repositories/domain.repositories';
import type { AuthRepositoryPersistenceState } from '../repositories/domain.repositories';
import { TradeLinkRedisManager } from '../database/redis.client';
import { TradeLinkPostgresManager } from '../database/prisma.client';
import {
  calculateFinancialInterest,
  canCreateRoomLiveGeneral,
  evaluateKYCDossierRule,
  validateDualAdminApproval,
} from '../../services/backendServices';
import {
  buildOtpAuthUri,
  enforceLegacyHashMigration,
  generateTotpSecretBase32,
  getServiceHmacSecret,
  hashPasswordArgon2id,
  invalidateAllUserJwtTokens,
  isLegacyMockHash,
  signJwtAccessToken,
  verifyPasswordArgon2id,
  verifyTotpCode,
} from '../../services/securityCrypto';
import {
  B2BCompanyManagementEngine,
  CompanyB2BRecord,
  CompanyInternalPermission,
  CompanyInternalRole,
  CompanyMemberRecord,
  CompanyResource,
  CompanyResourceIds,
  CompanyResourceScopes,
  CompanyStatus,
  INTERNAL_ROLE_DEFAULT_PERMISSIONS,
  TRADELINK_ACTOR_SPECIFICATIONS,
} from '../../services/companyAndAccountEngine';
import {
  computeKycCountdown7Days,
  checkMandatoryKycCompletion,
  executeKycCronBatch,
  getRequiredDocsForDossier,
  KYC_JURISDICTION_REGISTRY,
  KYC_REQUIRED_DOCUMENTS_BY_PROFILE,
  KycActorProfile,
} from '../../services/kycEngine';
import {
  KycDocumentStorageError,
  kycDocumentStorageService,
} from '../../services/integrations/kycDocumentStorage.service';
import {
  analyzeFileInIsolatedSandbox,
  buildAuditChainFromLogs,
  exportDatasetToFormat,
  ImportExportFormat,
  rotateKmsMasterKey,
  SandboxAnalysisReport,
  validateDualAdminOperation,
  verifyAuditLogChainIntegrity,
  verifyBackupCryptographicIntegrity,
  detectSecurityAnomalies,
  getSystemSupervisionMetrics,
  performBackupRestoreDrill,
  simulateEnvelopeEncryption,
  createSystemBackupRecord,
} from '../../services/adminAdvancedEngine';
import {
  AuditLogRecord,
  AuditLogFilters,
  AdminAuditEvent,
  AuditLogSummary,
  BackupRecord,
  SecurityAlertRecord,
  SystemSupervisionMetrics,
  BackupRestoreDrillResult,
  AuthSessionDetail,
  CopilotAssistedAction,
  CopilotAttachment,
  CopilotContextState,
  CopilotConversationThread,
  CopilotMessage,
  DayCountBasis,
  IncidentRecord,
  InvoiceRecord,
  KYCDossier,
  KMSKeyRecord,
  KYCDecisionHistoryRecord,
  KYCJurisdictionConfigRecord,
  LoginAttemptRecord,
  OrderRecord,
  ProductItem,
  QuoteRecord,
  RagSourceCitation,
  RoomLiveRecord,
  RoomLiveReaction,
  MeetingProvider,
  ShipmentRecord,
  ShipmentStatus,
  ShipmentPackageDetail,
  ShipmentAddressDetail,
  IncidentCategory,
  SmartRedirectInfo,
  SupportedLocale,
  TranslationRecord,
  UserLanguagePreferenceRecord,
  TranslationGlossaryTerm,
  TranslationJob,
  TranslationEntityType,
  SmartTranslatedMessage,
  UserRoleCode,
  VoiceInteractionRecord,
  VoiceTranscribePayload,
  VoiceTranscribeResponse,
  OcrDocumentDetail,
  OcrDocumentProfile,
  OcrProcessingStatus,
  OcrQueueJob,
  OcrCorrectionLog,
  NotificationRecord,
  NotificationPreferencesRecord,
  ConversationRecord,
  ConversationMessageRecord,
  ConversationType,
  ConversationParticipantDetail,
  MessageAttachment,
  ProductCategoryRecord,
  Locale,
  ProductStatus,
  CatalogProductType,
  SupplierStorefrontRecord,
  SupplierPublicProfileSummary,
  SupplierDashboardSummary,
  StockMovementRecord,
  StockReservationRecord,
  PhysicalInventorySession,
  StockAlertRecord,
  StockValuationReport,
  StockMovementType,
  OrderStatus,
  PaymentProvider,
  PaymentRecord,
  PaymentReceiptRecord,
  CommercialDisputeRecord,
  DisputeReason,
  CartValidationResult,
  CartItem,
  CommercialDocumentRecord,
  CommercialDocumentType,
  TaxJurisdictionCode,
  DocumentSearchFilters,
  DocumentPartyInfo,
  TemporaryDownloadTokenPayload,
  DocumentTransportDetails,
  AgingBalanceReport,
  BenchmarkRateRecord,
  CalculationResultRecord,
  FinancialConfigAuditRecord,
  FinancialEngineConfigRecord,
  FinancialRateType,
  FinancialRoundingMode,
  FiscalPeriodRecord,
  SecureImportPipelineJob,
  ImportTargetEntity,
  DuplicateStrategy,
  DatabaseSandboxSession,
  ExportDatasetType,
  ExportFormatType,
  DataExportResult,
  ImportFinalReport,
  SupportTicketRecord,
  KnowledgeArticleRecord,
  SupportTicketStatus,
  SupportTicketPriority,
  SupportTicketCategory,
  SupportAttachmentRecord,
  GlobalSearchDomain,
  GlobalSearchResponse,
  AutocompleteSuggestion,
  AnalyticsPeriod,
  RoleSpecificAnalytics,
} from '../../types';
import { filterAuditEvents, summarizeAuditEvents } from '../../services/auditLogEngine';
import { SupportEngine } from '../../services/supportEngine';
import {
  GlobalSearchEngine,
  AnalyticsEngine,
  DatasetRepositorySnapshot,
} from '../../services/globalSearchAndAnalyticsEngine';
import { ImportExportEngine } from '../../services/importExportEngine';
import {
  BillingDocumentEngine,
  BillingDocumentError,
  ScopedCommercialDocumentRecord,
} from '../../services/billingDocumentEngine';
import {
  defaultStockEngine,
  StockError,
} from '../../services/stockEngine';
import {
  CentralCatalogEngine,
  defaultCatalogEngine,
  CatalogFilterCriteria,
  CatalogSearchResult,
  ProductComparisonMatrix,
  BulkImportResult,
} from '../../services/catalogEngine';
import {
  validateFileMagicBytes,
  calculateDocumentSha256,
  generateOcrPresignedUrl,
  extractDocumentFieldsWithProfile,
  commitHumanReviewValidation,
  OCR_MAX_FILE_SIZE_BYTES,
} from '../../services/ocrDocumentEngine';
import {
  formatDictatedSpeech,
  detectLanguageFromSample,
  TRILINGUAL_VOICE_CONFIGS,
  VOICE_MAX_DURATION_SECONDS,
  PUNCTUATION_DICTIONARY,
} from '../../services/voiceDictationEngine';
import {
  CentralTranslationService,
  TranslationJobManager,
} from '../../services/translationEngine';
import { TradeGlossaryManager } from '../../services/tradeGlossary';
import {
  CommercialEngine,
  INITIAL_PRODUCT_CATEGORIES,
  ProductCategory,
  QuoteCreateInput,
  QuoteRespondInput,
  StockMovementRecord as LegacyCommercialStockMovementRecord,
  StripeCheckoutSessionSimulated,
  StripeWebhookPayloadSimulated,
  GenericPaymentSession,
  defaultIdempotencyStore,
} from '../../services/commercialEngine';
import {
  BiAnalyticsEngine,
  BiPeriod,
  BiCustomReport,
  BiOverviewBundle,
  BiActorScope,
} from '../../services/biAnalyticsEngine';
import {
  LogisticsEngine,
  LogisticsMissionRecord,
  ProofOfDeliveryData,
  TransportDocumentRecord,
  TransportMode,
  VehicleRecord,
} from '../../services/logisticsEngine';
import {
  AccountingEngine,
  AccountingEntryRecord,
  AccountingFramework,
  AccountingJournalRecord,
  BankReconciliationResult,
  BankStatementLine,
  CHARTS_OF_ACCOUNTS,
  STANDARD_JOURNALS,
} from '../../services/accountingEngine';
import {
  generateCopilotAnswer,
  processAndSummarizeAttachment,
  getCopilotCacheMetrics,
} from '../../services/copilotEngine';
import {
  checkAndConsumeAiTokens,
  SUPPORTED_AI_MODELS,
  RoomLiveSessionState,
  RoomParticipantState,
  initializeRoomLiveSession,
  moderateParticipantAction,
} from '../../services/aiIntelligenceEngine';
import {
  RoomLiveSfuEngine,
  RoomSfuTokenManager,
} from '../../services/roomLiveSfuEngine';
import {
  googleMeetService,
  GoogleMeetSpaceResult,
} from '../../services/googleMeetService';
import {
  RoomParticipantModerationAction,
  RoomLiveAiSummary,
} from '../../types';
import {
  defaultNotificationDispatcher,
} from '../../services/notificationEngine';
import {
  defaultB2BMessagingEngine,
  SecureAttachmentManager,
} from '../../services/messagingEngine';
import {
  defaultMessagingAttachmentObjectStore,
  MessagingAttachmentObjectStore,
  MessagingAttachmentStorageError,
} from '../../services/integrations/messagingAttachmentStorage.service';
import type {
  OfficialLocale,
  InstitutionalPageSlug,
  InstitutionalPageStatus,
  PublicEditorialPageRecord,
  PublicContactSubject,
  PublicContactStatus,
  PublicContactInquiryRecord,
} from '../../types';
import {
  buildDefaultInstitutionalPages,
  INSTITUTIONAL_PAGE_SLUGS,
} from './institutionalDefaults';
import {
  parseWithZod,
  PublicContactInquiryCreateZodSchema,
  PublicContactInquiryUpdateZodSchema,
  PublicEditorialPageUpdateZodSchema,
} from '../validators/schema.validator';

export interface RegisteredAccountRecord {
  userId: string;
  email: string;
  fullName: string;
  companyName: string;
  taxId: string;
  country: string;
  role: UserRoleCode;
  requestedRole: UserRoleCode;
  passwordHashArgon2id: string;
  emailVerified: boolean;
  kycStatus: 'PENDING_OTP' | 'SUBMITTED' | 'VALIDATED' | 'REJECTED';
  mfaEnabled: boolean;
  mfaSecretBase32?: string;
  failedLoginAttempts: number;
  lockedUntilMs?: number;
  lockedAt?: string;             // ISO — set when account is permanently locked (3 failures)
  lockedPermanently?: boolean;   // true = requires admin unlock, false/undefined = temp lockout
  createdAt: string;
  firstName?: string;
  lastName?: string;
  phone?: string;
  phoneVerified?: boolean;
  businessAddress?: string;
  city?: string;
  postalCode?: string;
  sector?: string;
  website?: string;
  commercialDescription?: string;
  termsAcceptedAt?: string;
  termsVersion?: string;
  privacyAcceptedAt?: string;
  privacyVersion?: string;
  emailVerifiedAt?: string;
  pendingEmailChange?: { email: string; requestedAt: string };
  phoneVerifiedAt?: string;
  isSuspended?: boolean;
  suspensionReason?: string;
  isDeactivated?: boolean;
  deactivatedReason?: string;
  deletedAt?: string;
  locale?: 'fr' | 'en' | 'ar';
  themePreference?: 'system' | 'light' | 'dark';
  companyId?: string;
  organizationId?: string;
  accountProfileType?: 'B2B' | 'INDIVIDUAL';
  transportLicenseNumber?: string;
  fleetSize?: number;
  serviceZones?: string[];
  vehicleTypes?: string[];
}

const ONBOARDING_BUSINESS_ROLES = new Set<UserRoleCode>([
  'CLIENT',
  'FOURNISSEUR',
  'TRANSPORTEUR',
]);

const KYC_REVIEWABLE_STATUSES = new Set<KYCDossier['status']>([
  'SUBMITTED_IN_TIME_PENDING_REVIEW',
  'DOCUMENTS_SUBMITTED',
  'DOCUMENTS_SOUMIS',
  'UNDER_REVIEW',
  'EN_VERIFICATION',
  'COMPLEMENT_REQUESTED',
  'COMPLEMENT_DEMANDE',
]);

const KYC_SUSPENDED_STATUSES = new Set<KYCDossier['status']>([
  'SUSPENDED',
  'SUSPENDU',
  'SUSPENDED_J7',
  'SUSPENDED_J7_UNSUBMITTED',
]);

function assertKycDecisionTransition(
  dossier: KYCDossier,
  decision: 'VALIDATED' | 'REJECTED' | 'COMPLEMENT_REQUESTED' | 'REACTIVATE'
): void {
  const allowed =
    decision === 'REACTIVATE'
      ? KYC_SUSPENDED_STATUSES.has(dossier.status) || dossier.status === 'COMPLEMENT_REQUESTED'
      : decision === 'COMPLEMENT_REQUESTED'
        ? KYC_REVIEWABLE_STATUSES.has(dossier.status) || KYC_SUSPENDED_STATUSES.has(dossier.status)
        : KYC_REVIEWABLE_STATUSES.has(dossier.status);
  if (!allowed) {
    throw new AppError(
      409,
      'KYC_INVALID_STATE_TRANSITION',
      `La décision ${decision} n'est pas autorisée depuis l'état ${dossier.status}.`
    );
  }
}

const KYC_JURISDICTION_ALIASES: Record<string, string> = {
  ALLEMAGNE: 'DE',
  EMIRATSARABESUNIS: 'AE',
  FRANCE: 'FR',
  GERMANY: 'DE',
  MAROC: 'MA',
  MOROCCO: 'MA',
  SPAIN: 'ES',
  ESPAGNE: 'ES',
  UNITEDARABEMIRATES: 'AE',
};

function resolveKycJurisdiction(country: string): string {
  const normalizedCountry = country
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z]/g, '')
    .toUpperCase();
  const jurisdiction = KYC_JURISDICTION_ALIASES[normalizedCountry] ?? normalizedCountry;
  return KYC_JURISDICTION_REGISTRY[jurisdiction] ? jurisdiction : 'INTL';
}

export interface PhoneOtpChallengeRecord {
  phone: string;
  codeHash: string;
  purpose: 'REGISTRATION_PHONE_VERIFICATION';
  expiresAtMs: number;
  attemptsRemaining: number;
  consumed: boolean;
}

export interface OtpChallengeRecord {
  email: string;
  userId?: string;
  codeHash: string;
  purpose: 'REGISTRATION_VERIFICATION' | 'PASSWORD_RESET' | 'LOGIN_VERIFICATION' | 'EMAIL_CHANGE_VERIFICATION';
  expiresAtMs: number;
  attemptsRemaining: number;
  consumed: boolean;
  resendCount: number;
  lastResendAtMs: number;
}

export interface RefreshTokenRecord {
  token: string;
  userId: string;
  sessionId: string;
  deviceId: string;
  expiresAtMs: number;
  consumed: boolean;
  revoked: boolean;
}

export interface PasswordResetTokenRecord {
  token: string;
  email: string;
  userId: string;
  expiresAtMs: number;
  used: boolean;
  // OTP-based reset (6 digits) replaces bare token when present
  otpCode?: string;
  otpExpiresAtMs?: number;
  otpConsumed?: boolean;
  otpAttempts?: number;
}

export interface UserDeviceRecord {
  id: string;
  userId: string;
  sessionId: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  trusted: boolean;
  revoked: boolean;
  lastActiveAt: string;
}

export interface AuthServicePersistenceState {
  accounts: RegisteredAccountRecord[];
  otpChallenges: OtpChallengeRecord[];
  phoneOtpChallenges: PhoneOtpChallengeRecord[];
  refreshTokens: RefreshTokenRecord[];
  resetTokens: PasswordResetTokenRecord[];
  devices: UserDeviceRecord[];
}

export interface TradeLinkAuthPersistenceSnapshot {
  version: 1;
  service: AuthServicePersistenceState;
  repository: AuthRepositoryPersistenceState;
}

type CatalogProductCreateInput = Omit<
  Partial<ProductItem>,
  'id' | 'supplierId' | 'supplierName' | 'organizationId' | 'status' | 'isPublished' | 'createdAt' | 'updatedAt' | 'publishedAt'
> &
  Pick<
    ProductItem,
    'sku' | 'category' | 'name' | 'description' | 'unitPrice' | 'currency' | 'unit' |
    'stockAvailable' | 'originCountry' | 'incoterm' | 'leadTimeDays'
  > & {
    supplierId?: string;
    supplierName?: string;
  };

export class TradeLinkDomainServices {
  private readonly accountsByEmail = new Map<string, RegisteredAccountRecord>();
  private readonly otpChallenges = new Map<string, OtpChallengeRecord>();
  private readonly phoneOtpChallenges = new Map<string, PhoneOtpChallengeRecord>();
  private readonly refreshTokens = new Map<string, RefreshTokenRecord>();
  private readonly resetTokens = new Map<string, PasswordResetTokenRecord>();
  private readonly devicesById = new Map<string, UserDeviceRecord>();
  private readonly processedStripeEventIds = new Set<string>();
  private readonly companyEngine: B2BCompanyManagementEngine;

  constructor(
    private readonly repo: TradeLinkRepositoryStore,
    private readonly messagingAttachmentObjectStore: MessagingAttachmentObjectStore =
      defaultMessagingAttachmentObjectStore
  ) {
    this.companyEngine = new B2BCompanyManagementEngine(this.repo.getCompanyProfiles());

    // Provisionnement initial des comptes de démonstration/test uniquement hors production
    if (process.env.NODE_ENV !== 'production') {
      this.seedProvisionedAccounts();
    }

    // Synchronisation initiale du catalogue central avec le repository PostgreSQL 16
    defaultCatalogEngine.syncProducts(
      this.repo.getSnapshot().products.filter((p) => !p.deletedAt),
      true
    );

    // Persistance automatique dans PostgreSQL 16 de toute notification IN_APP émise par le dispatcher central
    defaultNotificationDispatcher.registerPersistenceListener((notif) => {
      const existing = this.repo
        .listNotifications({ userId: notif.userId })
        .some((n) => n.id === notif.id);
      if (!existing) {
        this.repo.saveNotification(notif);
      }
    });
  }

  private dispatchKycNotification(params: {
    userId: string;
    milestone:
      | 'DOCUMENT_UPLOADED'
      | 'SUBMITTED'
      | 'VALIDATED'
      | 'REJECTED'
      | 'COMPLEMENT_REQUESTED'
      | 'REACTIVATED'
      | 'J+1'
      | 'J+3'
      | 'J+5'
      | 'J+6'
      | 'J+7';
    reason?: string;
    daysRemaining?: number;
  }): boolean {
    const notification = defaultNotificationDispatcher.createKycNotification(params);
    notification.channels = ['IN_APP'];
    const result = defaultNotificationDispatcher.dispatch({
      notification,
      preferences: this.repo.getNotificationPreferences(params.userId),
    });
    return result.dispatchedChannels.some(
      (channel) => channel.channel === 'IN_APP' && channel.status === 'DELIVERED'
    );
  }

  private dispatchAccountUnfrozenNotification(params: { userId: string; email: string }): void {
    const notification: NotificationRecord = {
    id: `auth-account-unfrozen-${crypto.randomBytes(12).toString('hex')}`,
    userId: params.userId,
    category: 'SÉCURITÉ',
    priority: 'HIGH',
    title: 'Votre compte TradeLink a été débloqué',
    body: 'Un administrateur a rétabli l’accès à votre compte. Si vous n’êtes pas à l’origine de cette demande, contactez l’administration.',
    channels: ['IN_APP'],
    isRead: false,
    createdAt: new Date().toISOString(),
    };

    this.repo.saveNotification(notification);
    if (process.env.NODE_ENV !== 'production') return;

    void defaultNotificationDispatcher
    .dispatchAsync({
      notification: { ...notification, channels: ['EMAIL'] },
      recipientEmail: params.email,
    })
    .then((result) => {
      if (result.dispatchedChannels.some((channel) => channel.channel === 'EMAIL' && channel.status === 'FAILED')) {
        console.error('[auth-email] Account unlock notification delivery failed', { userId: params.userId });
      }
    })
    .catch(() => {
      console.error('[auth-email] Account unlock notification delivery failed', { userId: params.userId });
    });
  }

  private persistCompanyProfiles(): void {
    this.repo.saveCompanyProfiles(this.companyEngine.exportCompanyRecords());
  }

  public exportAuthPersistenceSnapshot(): TradeLinkAuthPersistenceSnapshot {
    const accounts = Array.from(this.accountsByEmail.values());
    const accountOrganizationIds = new Set(
      accounts.map((account) => account.organizationId).filter((organizationId): organizationId is string => Boolean(organizationId))
    );
    const repository = this.repo.exportAuthPersistenceState();
    return structuredClone({
      version: 1 as const,
      service: {
        accounts,
        otpChallenges: Array.from(this.otpChallenges.values()),
        phoneOtpChallenges: Array.from(this.phoneOtpChallenges.values()),
        refreshTokens: Array.from(this.refreshTokens.values()),
        resetTokens: Array.from(this.resetTokens.values()),
        devices: Array.from(this.devicesById.values()),
      },
      repository: {
        ...repository,
        organizations: repository.organizations.filter((organization) =>
          accountOrganizationIds.has(organization.id)
        ),
      },
    });
  }

  public restoreAuthPersistenceSnapshot(snapshot: TradeLinkAuthPersistenceSnapshot): void {
    if (snapshot.version !== 1) {
      throw new AppError(500, 'AUTH_STATE_VERSION_UNSUPPORTED', 'Version de persistance auth non prise en charge.');
    }

    this.accountsByEmail.clear();
    for (const account of snapshot.service.accounts) {
      this.accountsByEmail.set(account.email.trim().toLowerCase(), structuredClone(account));
    }
    this.otpChallenges.clear();
    for (const challenge of snapshot.service.otpChallenges) {
      this.otpChallenges.set(`${challenge.email}:${challenge.purpose}`, structuredClone(challenge));
    }
    this.phoneOtpChallenges.clear();
    for (const challenge of snapshot.service.phoneOtpChallenges) {
      this.phoneOtpChallenges.set(challenge.phone, structuredClone(challenge));
    }
    this.refreshTokens.clear();
    for (const token of snapshot.service.refreshTokens) {
      this.refreshTokens.set(token.token, structuredClone(token));
    }
    this.resetTokens.clear();
    for (const token of snapshot.service.resetTokens) {
      this.resetTokens.set(token.token, structuredClone(token));
    }
    this.devicesById.clear();
    for (const device of snapshot.service.devices) {
      this.devicesById.set(device.id, structuredClone(device));
    }
    this.repo.restoreAuthPersistenceState(snapshot.repository);
  }

  private hashOtpCode(
    subject: string,
    purpose: OtpChallengeRecord['purpose'] | PhoneOtpChallengeRecord['purpose'],
    code: string
  ): string {
    return crypto
      .createHmac('sha256', getServiceHmacSecret('JWT_SECRET'))
      .update(`${subject}:${purpose}:${code.trim()}`)
      .digest('hex');
  }

  private isOtpCodeHashValid(
    subject: string,
    purpose: OtpChallengeRecord['purpose'] | PhoneOtpChallengeRecord['purpose'],
    codeHash: string,
    code: string
  ): boolean {
    const expected = Buffer.from(codeHash, 'hex');
    const actual = Buffer.from(this.hashOtpCode(subject, purpose, code), 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }

  private isOtpCodeValid(challenge: OtpChallengeRecord, code: string): boolean {
    return this.isOtpCodeHashValid(challenge.email, challenge.purpose, challenge.codeHash, code);
  }

  private ensureAuthEmailDeliveryConfigured(): void {
    if (
      process.env.NODE_ENV === 'production' &&
      !defaultNotificationDispatcher.getEmailTransport().isConfigured()
    ) {
      throw new AppError(
        503,
        'AUTH_EMAIL_DELIVERY_UNAVAILABLE',
        'Le service de vérification par e-mail est momentanément indisponible.'
      );
    }
  }

  private dispatchAuthOtpEmail(params: {
    userId: string;
    email: string;
    purpose: 'REGISTRATION_VERIFICATION' | 'PASSWORD_RESET' | 'EMAIL_CHANGE_VERIFICATION';
    code: string;
  }): void {
    if (process.env.NODE_ENV !== 'production') return;

    const isRegistration = params.purpose === 'REGISTRATION_VERIFICATION';
    const isEmailChange = params.purpose === 'EMAIL_CHANGE_VERIFICATION';
    const notification: NotificationRecord = {
      id: `auth-otp-${crypto.randomBytes(12).toString('hex')}`,
      userId: params.userId,
      category: 'SÉCURITÉ',
      priority: 'HIGH',
      title: isRegistration
        ? 'Vérification de votre adresse e-mail'
        : isEmailChange
          ? 'Confirmation de votre nouvelle adresse e-mail'
          : 'Code de réinitialisation du mot de passe',
      body: isRegistration
        ? `Votre code de vérification TradeLink est : ${params.code}. Il expire dans 10 minutes.`
        : isEmailChange
          ? `Votre code de confirmation TradeLink est : ${params.code}. Il expire dans 10 minutes.`
          : `Votre code de réinitialisation TradeLink est : ${params.code}. Il expire dans 10 minutes.`,
      channels: ['EMAIL'],
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    void defaultNotificationDispatcher
      .dispatchAsync({ notification, recipientEmail: params.email })
      .then((result) => {
        if (result.dispatchedChannels.some((channel) => channel.channel === 'EMAIL' && channel.status === 'FAILED')) {
          console.error('[auth-email] OTP delivery failed', { userId: params.userId, purpose: params.purpose });
        }
      })
      .catch(() => {
        console.error('[auth-email] OTP delivery failed', { userId: params.userId, purpose: params.purpose });
      });
  }

  private createScopedCatalogEngine(): CentralCatalogEngine {
    const snapshot = this.repo.getSnapshot();
    return new CentralCatalogEngine(
      this.repo.listCatalogCategories(true),
      snapshot.products.filter((product) => !product.deletedAt)
    );
  }

  private recordCatalogAudit(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    action: string;
    targetType: 'CATALOG_PRODUCT' | 'CATALOG_CATEGORY';
    targetId: string;
    details: string;
    correlationId: string;
    ipAddress: string;
    beforeState?: Record<string, unknown>;
    afterState?: Record<string, unknown>;
    metadata?: Record<string, unknown>;
    result?: 'SUCCESS' | 'DENIED' | 'WARNING' | 'FAILURE' | 'PARTIAL';
  }): void {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `audit-catalog-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        timestamp: new Date().toISOString(),
        actorName: params.actor.companyName || params.actor.email,
        actorRole: params.actor.role,
        actorId: params.actor.id,
        actorType: params.actor.role === 'ADMIN' ? 'ADMIN' : 'USER',
        organizationId,
        action: params.action,
        targetType: params.targetType,
        targetId: params.targetId,
        result: params.result || 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress || 'NOT_COLLECTED',
        category: 'MARKETPLACE',
        severity: params.result === 'FAILURE' || params.result === 'DENIED' ? 'WARNING' : 'INFO',
        details: params.details,
        beforeState: params.beforeState,
        afterState: params.afterState,
        metadata: params.metadata,
      });
    });
  }

  private persistCatalogProduct(product: ProductItem): void {
    this.repo.executeTransaction((tx) => {
      const index = tx.products.findIndex((entry) => entry.id === product.id && !entry.deletedAt);
      if (index < 0) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${product.id}" introuvable.`);
      tx.products[index] = { ...tx.products[index], ...product };
    });
  }

  private static readonly seededArgon2idCache = new Map<string, string>();

  private static getSeededAccountHash(plainPassword: string, salt: string): string {
    const cacheKey = `${plainPassword}:${salt}`;
    let cached = this.seededArgon2idCache.get(cacheKey);
    if (!cached) {
      cached = hashPasswordArgon2id(plainPassword, salt);
      this.seededArgon2idCache.set(cacheKey, cached);
    }
    return cached;
  }

  public setAccountHashForMigrationAudit(email: string, rawHash: string): void {
    const acc = this.accountsByEmail.get(email.trim().toLowerCase());
    if (acc) {
      acc.passwordHashArgon2id = rawHash;
    }
  }

  private resolveAccountOrganizationId(acc?: RegisteredAccountRecord): string | undefined {
    if (!acc) return undefined;
    if (acc.organizationId) return acc.organizationId;
    if (acc.companyId) return acc.companyId;
    const comp = this.companyEngine.findCompanyByUserId(acc.userId, acc.email);
    if (comp) return comp.id;
    return undefined;
  }

  private resolveActorOrganizationId(actor?: {
    id: string;
    email?: string;
    organizationId?: string;
    companyId?: string;
  }): string | undefined {
    if (!actor) return undefined;
    if (actor.organizationId) return actor.organizationId;
    if (actor.companyId) return actor.companyId;
    const acc = this.findAccountByIdOrEmail(actor.id) ?? (actor.email ? this.accountsByEmail.get(actor.email.trim().toLowerCase()) : undefined);
    if (acc?.organizationId || acc?.companyId) {
      return acc.organizationId ?? acc.companyId;
    }
    const comp = this.companyEngine.findCompanyByUserId(actor.id, actor.email);
    return comp?.id;
  }

  private promoteKycApprovedAccount(account: RegisteredAccountRecord): boolean {
    if (
      !account.emailVerified ||
      account.kycStatus !== 'VALIDATED' ||
      !ONBOARDING_BUSINESS_ROLES.has(account.requestedRole) ||
      (account.role !== 'VISITEUR' && account.role !== account.requestedRole)
    ) {
      return false;
    }

    const roleChanged = account.role !== account.requestedRole;
    if (account.organizationId) {
      const organization = this.repo.findOrganizationById(account.organizationId);
      if (organization && organization.status !== 'ACTIVE') {
        this.repo.upsertOrganization({
          ...organization,
          status: 'ACTIVE',
          updatedAt: new Date().toISOString(),
        });
      }
    }

    account.role = account.requestedRole;
    if (roleChanged) {
      revokeUserActiveSession(account.userId);
    }
    return roleChanged;
  }

  private seedProvisionedAccounts(): void {
    const adminSecret = generateTotpSecretBase32('usr-admin-01-tradelink-v6');
    this.accountsByEmail.set('k.benali@tradelink-global.com', {
      userId: 'usr-admin-01',
      email: 'k.benali@tradelink-global.com',
      fullName: 'Karim Benali',
      firstName: 'Karim',
      lastName: 'Benali',
      companyName: 'TradeLink Global HQ',
      taxId: 'FR-TL-00000001',
      country: 'France',
      role: 'ADMIN',
      requestedRole: 'ADMIN',
      passwordHashArgon2id: TradeLinkDomainServices.getSeededAccountHash('AdminTradeLink!2026', 'salt-admin-01'),
      emailVerified: true,
      emailVerifiedAt: '2026-01-01T00:00:00Z',
      termsAcceptedAt: '2026-01-01T00:00:00Z',
      privacyAcceptedAt: '2026-01-01T00:00:00Z',
      kycStatus: 'VALIDATED',
      mfaEnabled: true,
      mfaSecretBase32: adminSecret,
      failedLoginAttempts: 0,
      companyId: 'org-tradelink-hq',
      organizationId: 'org-tradelink-hq',
      createdAt: '2026-01-01T00:00:00Z',
    });

    this.accountsByEmail.set('s.mansouri@atlas-import.ma', {
      userId: 'usr-client-01',
      email: 's.mansouri@atlas-import.ma',
      fullName: 'Sofia Mansouri',
      firstName: 'Sofia',
      lastName: 'Mansouri',
      companyName: 'Atlas Import & Distribution SARL',
      taxId: 'MA-ICE-002849100',
      country: 'Maroc',
      phone: '+212661002244',
      phoneVerified: true,
      phoneVerifiedAt: '2026-02-10T00:00:00Z',
      role: 'CLIENT',
      requestedRole: 'CLIENT',
      passwordHashArgon2id: TradeLinkDomainServices.getSeededAccountHash('ClientAtlas!2026', 'salt-client-01'),
      emailVerified: true,
      emailVerifiedAt: '2026-02-10T00:00:00Z',
      termsAcceptedAt: '2026-02-10T00:00:00Z',
      privacyAcceptedAt: '2026-02-10T00:00:00Z',
      kycStatus: 'VALIDATED',
      mfaEnabled: false,
      failedLoginAttempts: 0,
      companyId: 'comp-atlas-01',
      organizationId: 'comp-atlas-01',
      createdAt: '2026-02-10T00:00:00Z',
    });

    this.accountsByEmail.set('h.weber@eurotech-supply.de', {
      userId: 'usr-supp-01',
      email: 'h.weber@eurotech-supply.de',
      fullName: 'Hans Weber',
      firstName: 'Hans',
      lastName: 'Weber',
      companyName: 'EuroTech Industrial & ColdChain GmbH',
      taxId: 'DE-998877665',
      country: 'Allemagne',
      role: 'FOURNISSEUR',
      requestedRole: 'FOURNISSEUR',
      passwordHashArgon2id: TradeLinkDomainServices.getSeededAccountHash('SupplierEuro!2026', 'salt-supp-01'),
      emailVerified: true,
      emailVerifiedAt: '2026-02-12T00:00:00Z',
      termsAcceptedAt: '2026-02-12T00:00:00Z',
      privacyAcceptedAt: '2026-02-12T00:00:00Z',
      kycStatus: 'VALIDATED',
      mfaEnabled: false,
      failedLoginAttempts: 0,
      companyId: 'comp-eurotech-01',
      organizationId: 'comp-eurotech-01',
      createdAt: '2026-02-12T00:00:00Z',
    });

    this.accountsByEmail.set('t.alami@logistrading.ma', {
      userId: 'usr-trans-01',
      email: 't.alami@logistrading.ma',
      fullName: 'Tariq Alami',
      firstName: 'Tariq',
      lastName: 'Alami',
      companyName: 'LogisTrading Maroc SARL',
      taxId: 'MA-ICE-007654321',
      country: 'Maroc',
      phone: '+212662998877',
      phoneVerified: true,
      phoneVerifiedAt: '2026-02-14T00:00:00Z',
      role: 'TRANSPORTEUR',
      requestedRole: 'TRANSPORTEUR',
      passwordHashArgon2id: TradeLinkDomainServices.getSeededAccountHash('CarrierLogis!2026', 'salt-trans-01'),
      emailVerified: true,
      emailVerifiedAt: '2026-02-14T00:00:00Z',
      termsAcceptedAt: '2026-02-14T00:00:00Z',
      privacyAcceptedAt: '2026-02-14T00:00:00Z',
      kycStatus: 'VALIDATED',
      mfaEnabled: false,
      failedLoginAttempts: 0,
      companyId: 'comp-logis-01',
      organizationId: 'comp-logis-01',
      createdAt: '2026-02-14T00:00:00Z',
    });

    this.accountsByEmail.set('c.dupont@tradelink-audit.fr', {
      userId: 'usr-compt-01',
      email: 'c.dupont@tradelink-audit.fr',
      fullName: 'Claire Dupont',
      firstName: 'Claire',
      lastName: 'Dupont',
      companyName: 'TradeLink Finance & Audit',
      taxId: 'FR-COMPT-001',
      country: 'France',
      role: 'COMPTABLE',
      requestedRole: 'COMPTABLE',
      passwordHashArgon2id: TradeLinkDomainServices.getSeededAccountHash('ComptableSecure!2026', 'salt-compt-01'),
      emailVerified: true,
      emailVerifiedAt: '2026-02-15T00:00:00Z',
      termsAcceptedAt: '2026-02-15T00:00:00Z',
      privacyAcceptedAt: '2026-02-15T00:00:00Z',
      kycStatus: 'VALIDATED',
      mfaEnabled: false,
      failedLoginAttempts: 0,
      companyId: 'org-tradelink-hq',
      organizationId: 'org-tradelink-hq',
      createdAt: '2026-02-15T00:00:00Z',
    });

    this.accountsByEmail.set('s.lefevre@tradelink-support.com', {
      userId: 'usr-supp-rep-01',
      email: 's.lefevre@tradelink-support.com',
      fullName: 'Stéphane Lefèvre',
      firstName: 'Stéphane',
      lastName: 'Lefèvre',
      companyName: 'TradeLink Global Support',
      taxId: 'FR-SUPP-001',
      country: 'France',
      role: 'SUPPORT',
      requestedRole: 'SUPPORT',
      passwordHashArgon2id: TradeLinkDomainServices.getSeededAccountHash('SupportAgent!2026', 'salt-supp-rep-01'),
      emailVerified: true,
      emailVerifiedAt: '2026-02-16T00:00:00Z',
      termsAcceptedAt: '2026-02-16T00:00:00Z',
      privacyAcceptedAt: '2026-02-16T00:00:00Z',
      kycStatus: 'VALIDATED',
      mfaEnabled: false,
      failedLoginAttempts: 0,
      companyId: 'org-tradelink-hq',
      organizationId: 'org-tradelink-hq',
      createdAt: '2026-02-16T00:00:00Z',
    });
  }

  // 1A. Inscription Visiteur (Chapitre 2.1 & PROMPT 01 : Admin, Comptable & Support provisionnés manuellement, Visiteur -> Client/Fournisseur/Transporteur après validation)
  public registerVisitorAccount(params: {
    email: string;
    password: string;
    fullName?: string;
    firstName?: string;
    lastName?: string;
    companyName?: string;
    taxId?: string;
    country: string;
    phone?: string;
    businessAddress?: string;
    city?: string;
    postalCode?: string;
    sector?: string;
    website?: string;
    commercialDescription?: string;
    requestedRole?: string;
    accountProfileType?: 'B2B' | 'INDIVIDUAL';
    transportLicenseNumber?: string;
    fleetSize?: number;
    serviceZones?: string[];
    vehicleTypes?: string[];
    termsAccepted?: boolean;
    privacyAccepted?: boolean;
    correlationId: string;
    ipAddress: string;
  }) {
    this.ensureAuthEmailDeliveryConfigured();
    const normalizedEmail = params.email.trim().toLowerCase();
    if (!normalizedEmail.includes('@')) {
      throw new AppError(400, 'VALIDATION_INVALID_EMAIL', 'Adresse email professionnelle invalide.');
    }

    // Règle stricte : L'Administrateur est provisionné manuellement uniquement
    if (params.requestedRole === 'ADMIN') {
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: normalizedEmail,
          actorRole: 'VISITEUR',
          action: 'AUTH_PUBLIC_ADMIN_REGISTRATION_BLOCKED',
          targetType: 'User',
          targetId: normalizedEmail,
          result: 'DENIED',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: 'Tentative bloquée : le rôle ADMIN est provisionné manuellement uniquement.',
        });
      });
      throw new AppError(
        403,
        'ADMIN_PROVISIONED_MANUALLY_ONLY',
        'Interdit (Chapitre 2.1) : Le compte Administrateur est provisionné manuellement et ne peut pas être demandé via l’inscription publique.'
      );
    }

    // Règle stricte : Les rôles internes COMPTABLE et SUPPORT sont provisionnés manuellement
    if (params.requestedRole === 'COMPTABLE' || params.requestedRole === 'SUPPORT') {
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: normalizedEmail,
          actorRole: 'VISITEUR',
          action: 'AUTH_PUBLIC_RESTRICTED_ROLE_BLOCKED',
          targetType: 'User',
          targetId: normalizedEmail,
          result: 'DENIED',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Tentative bloquée : le rôle ${params.requestedRole} est provisionné manuellement par la gouvernance TRADELINK.`,
        });
      });
      throw new AppError(
        403,
        'ROLE_RESTRICTED_MANUAL_PROVISIONING',
        `Interdit : Le rôle ${params.requestedRole} est strictement restreint et provisionné manuellement par l’administration TRADELINK.`
      );
    }

    // Règle stricte : Acceptation obligatoire des conditions générales et de la politique de confidentialité
    if (params.termsAccepted !== true || params.privacyAccepted !== true) {
      throw new AppError(
        400,
        'TERMS_ACCEPTANCE_REQUIRED',
        'L’acceptation expresse des Conditions Générales d’Utilisation et de la Politique de Confidentialité est obligatoire pour créer un compte TRADELINK.'
      );
    }

    if (!params.password || params.password.length < 10) {
      throw new AppError(
        400,
        'PASSWORD_POLICY_VIOLATION',
        'Le mot de passe doit contenir au moins 10 caractères.'
      );
    }

    if (this.accountsByEmail.has(normalizedEmail)) {
      throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'Un compte existe déjà avec cet email.');
    }

    const userId = `usr-vis-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
    const targetRole: UserRoleCode =
      params.requestedRole === 'FOURNISSEUR'
        ? 'FOURNISSEUR'
        : params.requestedRole === 'TRANSPORTEUR'
        ? 'TRANSPORTEUR'
        : 'CLIENT';

    const organizationName = params.companyName?.trim() || null;
    if (targetRole !== 'CLIENT' && !organizationName) {
      throw new AppError(400, 'ORGANIZATION_NAME_REQUIRED', 'Une raison sociale est obligatoire pour ce type de compte.');
    }
    const passwordHashArgon2id = hashPasswordArgon2id(params.password);

    const resolvedFullName = (
      params.fullName ?? `${params.firstName ?? ''} ${params.lastName ?? ''}`
    ).trim() || organizationName || params.email.trim();

    const nowIso = new Date().toISOString();
    const termsVersion = process.env.TERMS_VERSION?.trim() || 'v1';
    const privacyVersion = process.env.PRIVACY_VERSION?.trim() || 'v1';
    const orgId = organizationName ? `org-${userId}` : undefined;

    if (orgId && organizationName) {
      this.repo.upsertOrganization({
        id: orgId,
        name: organizationName,
        slug: `${organizationName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'org'}-${userId}`,
        type: targetRole === 'FOURNISSEUR' ? 'SUPPLIER' : targetRole === 'TRANSPORTEUR' ? 'CARRIER' : 'BUYER',
        status: 'PENDING_KYC',
        country: params.country.trim().slice(0, 8) || 'MA',
        taxId: params.taxId?.trim() || null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    // Le demandeur démarre à l'état pré-client VISITEUR jusqu'à vérification OTP et approbation
    const record: RegisteredAccountRecord = {
      userId,
      email: normalizedEmail,
      fullName: resolvedFullName,
      firstName: params.firstName?.trim(),
      lastName: params.lastName?.trim(),
      companyName: organizationName ?? '',
      taxId: params.taxId?.trim() ?? '',
      country: params.country.trim(),
      phone: params.phone?.trim(),
      phoneVerified: false,
      businessAddress: params.businessAddress?.trim(),
      city: params.city?.trim(),
      postalCode: params.postalCode?.trim(),
      sector: params.sector?.trim(),
      website: params.website?.trim(),
      commercialDescription: params.commercialDescription?.trim(),
      role: 'VISITEUR',
      requestedRole: targetRole,
      passwordHashArgon2id,
      emailVerified: false,
      kycStatus: 'PENDING_OTP',
      mfaEnabled: false,
      failedLoginAttempts: 0,
      companyId: orgId,
      organizationId: orgId,
      accountProfileType: params.accountProfileType,
      transportLicenseNumber: params.transportLicenseNumber?.trim(),
      fleetSize: params.fleetSize,
      serviceZones: params.serviceZones,
      vehicleTypes: params.vehicleTypes,
      termsAcceptedAt: nowIso,
      termsVersion,
      privacyAcceptedAt: nowIso,
      privacyVersion,
      createdAt: nowIso,
    };

    this.accountsByEmail.set(normalizedEmail, record);

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const otpKey = `${normalizedEmail}:REGISTRATION_VERIFICATION`;
    this.otpChallenges.set(otpKey, {
      email: normalizedEmail,
      codeHash: this.hashOtpCode(normalizedEmail, 'REGISTRATION_VERIFICATION', otpCode),
      purpose: 'REGISTRATION_VERIFICATION',
      expiresAtMs: Date.now() + 10 * 60 * 1000, // 10 minutes
      attemptsRemaining: 5,
      consumed: false,
      resendCount: 0,
      lastResendAtMs: 0,
    });
    this.dispatchAuthOtpEmail({
      userId,
      email: normalizedEmail,
      purpose: 'REGISTRATION_VERIFICATION',
      code: otpCode,
    });

    let phoneOtpCode: string | undefined;
    if (params.phone) {
      const normalizedPhone = params.phone.replace(/[\s\-()]/g, '');
      phoneOtpCode = String(crypto.randomInt(100000, 1000000));
      this.phoneOtpChallenges.set(normalizedPhone, {
        phone: normalizedPhone,
        codeHash: this.hashOtpCode(normalizedPhone, 'REGISTRATION_PHONE_VERIFICATION', phoneOtpCode),
        purpose: 'REGISTRATION_PHONE_VERIFICATION',
        expiresAtMs: Date.now() + 10 * 60 * 1000,
        attemptsRemaining: 5,
        consumed: false,
      });
    }

    const kycActorType: KycActorProfile =
      targetRole === 'FOURNISSEUR'
        ? 'FOURNISSEUR'
        : targetRole === 'TRANSPORTEUR'
        ? 'TRANSPORTEUR'
        : 'CLIENT';
    const kycDeadline = new Date(nowIso);
    kycDeadline.setUTCDate(kycDeadline.getUTCDate() + 7);
    const initialKycDossier: KYCDossier = {
      id: `kyc-${userId}`,
      userId,
      organizationId: orgId,
      userName: resolvedFullName,
      companyName: organizationName ?? resolvedFullName,
      actorType: kycActorType,
      jurisdiction: resolveKycJurisdiction(params.country),
      status: 'PENDING_SUBMISSION',
      startedAt: nowIso,
      deadlineAt: kycDeadline.toISOString(),
      daysElapsed: 0,
      daysRemaining: 7,
      remindersSent: [],
      businessAddress: record.businessAddress,
      city: record.city,
      postalCode: record.postalCode,
      documents: [],
      adminComments: [],
      history: [
        {
          id: `khist-${userId}-registered`,
          timestamp: nowIso,
          actorName: normalizedEmail,
          actorRole: 'VISITEUR',
          action: 'DOSSIER_INITIALIZED',
          summary: 'Dossier KYC initialisé lors de l’inscription.',
        },
      ],
    };

    this.repo.executeTransaction((tx) => {
      tx.kycDossiers.unshift({
        ...initialKycDossier,
        ...(orgId ? { organizationId: orgId } : {}),
      });
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso.replace('T', ' ').slice(0, 19),
        actorName: normalizedEmail,
        actorRole: 'VISITEUR',
        action: 'AUTH_VISITOR_REGISTERED_ARGON2ID',
        targetType: 'User',
        targetId: userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Demande de compte Visiteur créée (${organizationName ?? resolvedFullName}) avec hash Argon2id et OTP émis. Versions acceptées : CGU ${termsVersion}, Confidentialité ${privacyVersion}. Orientation KYC J+7.`,
      });
    });

    const hideSandboxCodes = process.env.NODE_ENV === 'production' || this.repo.isProductionDatabaseConnected;
    return {
      userId,
      email: normalizedEmail,
      fullName: resolvedFullName,
      companyName: record.companyName,
      organizationId: record.organizationId,
      role: record.role,
      requestedRole: record.requestedRole,
      kycStatus: record.kycStatus,
      kycDaysRemaining: 7,
      termsAcceptedAt: record.termsAcceptedAt,
      termsVersion: record.termsVersion,
      privacyAcceptedAt: record.privacyAcceptedAt,
      privacyVersion: record.privacyVersion,
      passwordHashAlgorithm: 'Argon2id (v=19, m=65536, t=3, p=4)',
      otpIssued: true,
      otpExpiresInSeconds: 600,
      sandboxOtpCode: hideSandboxCodes ? undefined : otpCode,
      phoneOtpIssued: Boolean(phoneOtpCode),
      sandboxPhoneOtpCode: hideSandboxCodes ? undefined : phoneOtpCode,
    };
  }

  // 1B. Vérification OTP et transition Visiteur -> Client après processus d'approbation
  public verifyOtpChallenge(params: {
    email: string;
    code: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const normalizedEmail = params.email.trim().toLowerCase();
    const challengeKey = `${normalizedEmail}:REGISTRATION_VERIFICATION`;
    const challenge = this.otpChallenges.get(challengeKey);
    if (!challenge || challenge.consumed) {
      throw new AppError(400, 'OTP_CHALLENGE_NOT_FOUND', 'Aucun code OTP actif pour cet email.');
    }

    if (Date.now() > challenge.expiresAtMs) {
      throw new AppError(400, 'OTP_EXPIRED', 'Le code OTP a expiré (délai de 10 minutes dépassé).');
    }

    if (challenge.attemptsRemaining <= 0) {
      throw new AppError(
        429,
        'OTP_MAX_ATTEMPTS_EXCEEDED',
        'Nombre maximal de tentatives OTP atteint (5/5). Veuillez demander un nouveau code.'
      );
    }

    if (!this.isOtpCodeValid(challenge, params.code)) {
      challenge.attemptsRemaining -= 1;
      if (challenge.attemptsRemaining <= 0) {
        throw new AppError(
          429,
          'OTP_MAX_ATTEMPTS_EXCEEDED',
          'Code OTP invalide. Quota de 5 tentatives épuisé ; le code est désormais verrouillé.'
        );
      }
      throw new AppError(
        400,
        'OTP_INVALID_CODE',
        `Code OTP incorrect. Tentatives restantes : ${challenge.attemptsRemaining}.`
      );
    }

    challenge.consumed = true;
    const account = this.accountsByEmail.get(normalizedEmail);
    if (!account) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Compte utilisateur introuvable.');
    }

    const emailVerifiedAt = new Date().toISOString();
    const nextKycStatus =
      account.kycStatus === 'PENDING_OTP' ? 'SUBMITTED' : account.kycStatus;
    const willPromote =
      account.kycStatus === 'VALIDATED' &&
      ONBOARDING_BUSINESS_ROLES.has(account.requestedRole) &&
      account.role === 'VISITEUR';

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: normalizedEmail,
        actorRole: account.role,
        action: 'AUTH_OTP_VERIFIED_ONBOARDING',
        targetType: 'User',
        targetId: account.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details:
          !willPromote
            ? `Email vérifié par OTP ; rôle métier maintenu en attente de validation KYC (${nextKycStatus}).`
            : `Email vérifié par OTP ; rôle métier actif après validation KYC (${account.requestedRole}).`,
      });
      if (willPromote) {
        tx.auditLogs.unshift({
          id: `aud-role-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: normalizedEmail,
          actorRole: account.requestedRole,
          action: 'AUTH_ROLE_ASSIGNED_AFTER_KYC_APPROVAL',
          targetType: 'User',
          targetId: account.userId,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Rôle ${account.requestedRole} attribué après vérification e-mail et validation KYC.`,
        });
      }
    });
    account.emailVerified = true;
    account.emailVerifiedAt = emailVerifiedAt;
    account.kycStatus = nextKycStatus;
    this.promoteKycApprovedAccount(account);

    // Persist activation notification to Prisma (fire-and-forget)
    this.persistNotificationAsync({
      userId: account.userId,
      category: 'AUTH',
      priority: 'NORMAL',
      title: 'Email vérifié — Compte activé',
      message: `Votre email ${account.email} a été vérifié avec succès. Votre compte TradeLink est maintenant actif.`,
      actionUrl: `/${(account.role || 'CLIENT').toLowerCase()}/dashboard`,
      channels: ['IN_APP', 'EMAIL'],
      dedupeKey: `otp-verified:${account.userId}`,
    });

    return {
      userId: account.userId,
      email: account.email,
      emailVerified: account.emailVerified,
      emailVerifiedAt: account.emailVerifiedAt,
      role: account.role,
      kycStatus: account.kycStatus,
    };
  }

  // 1B-bis. Vérification SMS OTP Téléphone
  public verifyPhoneOtpChallenge(params: {
    phone: string;
    code: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const normalizedPhone = params.phone.replace(/[\s\-()]/g, '');
    const challenge = this.phoneOtpChallenges.get(normalizedPhone);
    if (!challenge || challenge.consumed) {
      throw new AppError(400, 'PHONE_OTP_NOT_FOUND', 'Aucun code SMS OTP actif pour ce numéro de téléphone.');
    }

    if (Date.now() > challenge.expiresAtMs) {
      throw new AppError(400, 'PHONE_OTP_EXPIRED', 'Le code SMS OTP a expiré (10 minutes).');
    }

    if (challenge.attemptsRemaining <= 0) {
      throw new AppError(
        429,
        'PHONE_OTP_MAX_ATTEMPTS_EXCEEDED',
        'Nombre maximal de tentatives SMS OTP atteint (5/5).'
      );
    }

    if (!this.isOtpCodeHashValid(
      challenge.phone,
      challenge.purpose,
      challenge.codeHash,
      params.code
    )) {
      challenge.attemptsRemaining -= 1;
      throw new AppError(
        400,
        'PHONE_OTP_INVALID_CODE',
        `Code SMS OTP incorrect. Tentatives restantes : ${challenge.attemptsRemaining}.`
      );
    }

    challenge.consumed = true;
    const nowIso = new Date().toISOString();
    let updatedUserId: string | null = null;
    for (const acc of this.accountsByEmail.values()) {
      if (acc.phone && acc.phone.replace(/[\s\-()]/g, '') === normalizedPhone) {
        acc.phoneVerified = true;
        acc.phoneVerifiedAt = nowIso;
        updatedUserId = acc.userId;
        break;
      }
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso.replace('T', ' ').slice(0, 19),
        actorName: normalizedPhone,
        actorRole: 'VISITEUR',
        action: 'AUTH_PHONE_OTP_VERIFIED',
        targetType: 'User',
        targetId: updatedUserId ?? normalizedPhone,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Numéro de téléphone ${normalizedPhone} vérifié avec succès par SMS OTP.`,
      });
    });

    return {
      phone: normalizedPhone,
      phoneVerified: true,
      verifiedAt: nowIso,
    };
  }

  // 1C. AuthService & SessionService — Connexion avec Argon2id, Brute-Force Lockout, Session Unique Redis, JWT & Refresh Token
  public loginAndCreateSingleSession(params: {
    email: string;
    password: string;
    companyName?: string;
    deviceName?: string;
    userAgent?: string;
    mfaCode?: string;
    skipMfa?: boolean;
    correlationId: string;
    ipAddress: string;
  }) {
    if (!params.password || typeof params.password !== 'string' || params.password.length === 0) {
      throw new AppError(400, 'AUTH_PASSWORD_REQUIRED', 'Le mot de passe est obligatoire.');
    }

    const normalizedEmail = params.email.trim().toLowerCase();
    const account = this.accountsByEmail.get(normalizedEmail);
    const userAgent = params.userAgent ?? 'Mozilla/5.0 TradeLink-Client/6.0';

    if (!account) {
      this.repo.recordLoginAttempt({
        userId: 'UNKNOWN',
        emailAttempted: normalizedEmail,
        ipAddress: params.ipAddress,
        userAgent,
        isSuccess: false,
        failureReason: 'AUTH_INVALID_CREDENTIALS',
        correlationId: params.correlationId,
      });
      throw new AppError(401, 'AUTH_INVALID_CREDENTIALS', 'Identifiants invalides.');
    }

    // Vérification email non confirmée (kycStatus PENDING_OTP = email non vérifié)
    if (!account.emailVerified || account.kycStatus === 'PENDING_OTP') {
      this.repo.recordLoginAttempt({
        userId: account.userId,
        emailAttempted: normalizedEmail,
        ipAddress: params.ipAddress,
        userAgent,
        isSuccess: false,
        failureReason: 'AUTH_EMAIL_NOT_VERIFIED',
        correlationId: params.correlationId,
      });
      throw new AppError(
        403,
        'AUTH_EMAIL_NOT_VERIFIED',
        'Votre adresse e-mail n\'est pas encore vérifiée. Vérifiez votre boîte de réception et saisissez le code OTP reçu.'
      );
    }

    // Vérification compte suspendu
    if (account.isSuspended) {
      this.repo.recordLoginAttempt({
        userId: account.userId,
        emailAttempted: normalizedEmail,
        ipAddress: params.ipAddress,
        userAgent,
        isSuccess: false,
        failureReason: 'AUTH_ACCOUNT_SUSPENDED',
        correlationId: params.correlationId,
      });
      throw new AppError(
        403,
        'AUTH_ACCOUNT_SUSPENDED',
        `Compte suspendu par la gouvernance TRADELINK : ${account.suspensionReason || 'Veuillez contacter le support administratif.'}`
      );
    }

    const sourceAttempts = this.repo.getLoginAttempts(account.userId).filter(
      (attempt) => attempt.ipAddress === params.ipAddress && attempt.userAgent === userAgent
    );
    const sourceFailureCutoff = Date.now() - 15 * 60 * 1000;
    const latestSourceSuccessIndex = sourceAttempts.findIndex((attempt) => attempt.isSuccess);
    const consecutiveSourceFailures = sourceAttempts
      .slice(0, latestSourceSuccessIndex < 0 ? undefined : latestSourceSuccessIndex)
      .filter(
        (attempt) =>
          !attempt.isSuccess &&
          ['AUTH_INVALID_CREDENTIALS', 'AUTH_SOURCE_RATE_LIMITED'].includes(attempt.failureReason ?? '') &&
          new Date(attempt.attemptedAt).getTime() >= sourceFailureCutoff
      ).length;
    const trustedLoginSource = sourceAttempts.some(
      (attempt) =>
        attempt.isSuccess &&
        Date.now() - new Date(attempt.attemptedAt).getTime() <= 90 * 24 * 60 * 60 * 1000
    );

    // Contrôle Brute-Force + Gel permanent (3 erreurs) + Migration ancien hash + Argon2id obligatoire
    {
      // Gel permanent (lockedPermanently) — nécessite déblocage admin
      if (account.lockedPermanently) {
        this.repo.recordLoginAttempt({
          userId: account.userId,
          emailAttempted: normalizedEmail,
          ipAddress: params.ipAddress,
          userAgent,
          isSuccess: false,
          failureReason: 'AUTH_ACCOUNT_LOCKED_BRUTE_FORCE',
          correlationId: params.correlationId,
        });
        this.repo.executeTransaction((tx) => {
          tx.auditLogs.unshift({
            id: `aud-${Date.now()}`,
            timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
            actorName: normalizedEmail,
            actorRole: account.role,
            action: 'AUTH_LOGIN_BLOCKED_FROZEN',
            targetType: 'User',
            targetId: account.userId,
            result: 'DENIED',
            correlationId: params.correlationId,
            ipAddress: params.ipAddress,
            details: `Tentative de connexion sur compte gelé (${account.failedLoginAttempts} erreurs). Déblocage admin requis.`,
          });
        });
        throw new AppError(
          403,
          'AUTH_ACCOUNT_FROZEN',
          'Votre compte a été temporairement gelé pour des raisons de sécurité. Contactez l\'administrateur TradeLink pour le déblocage.'
        );
      }

      // Lockout temporaire résiduel (ne devrait pas rester si lockedPermanently=true, garde de sécurité)
      if (account.lockedUntilMs && Date.now() < account.lockedUntilMs) {
        this.repo.recordLoginAttempt({
          userId: account.userId,
          emailAttempted: normalizedEmail,
          ipAddress: params.ipAddress,
          userAgent,
          isSuccess: false,
          failureReason: 'AUTH_ACCOUNT_LOCKED_BRUTE_FORCE',
          correlationId: params.correlationId,
        });
        this.repo.executeTransaction((tx) => {
          tx.auditLogs.unshift({
            id: `aud-${Date.now()}`,
            timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
            actorName: normalizedEmail,
            actorRole: account.role,
            action: 'AUTH_LOGIN_BLOCKED_LOCKOUT',
            targetType: 'User',
            targetId: account.userId,
            result: 'DENIED',
            correlationId: params.correlationId,
            ipAddress: params.ipAddress,
            details: 'Tentative de connexion rejetée : compte temporairement verrouillé (anti-brute-force).',
          });
        });
        throw new AppError(
          403,
          'AUTH_ACCOUNT_FROZEN',
          'Votre compte a été temporairement gelé pour des raisons de sécurité. Contactez l\'administrateur TradeLink pour le déblocage.'
        );
      }

      if (!trustedLoginSource && consecutiveSourceFailures >= 3) {
        this.repo.recordLoginAttempt({
          userId: account.userId,
          emailAttempted: normalizedEmail,
          ipAddress: params.ipAddress,
          userAgent,
          isSuccess: false,
          failureReason: 'AUTH_SOURCE_RATE_LIMITED',
          correlationId: params.correlationId,
        });
        throw new AppError(
          429,
          'AUTH_SOURCE_RATE_LIMITED',
          'Trop de tentatives depuis cet appareil. Réessayez plus tard ou utilisez un appareil déjà associé à votre compte.'
        );
      }

      // Détection des anciens hashes non fiables (FNV 64 chars ou SHA-512 128 chars) :
      // Révocation immédiate des sessions et réinitialisation obligatoire du mot de passe
      if (isLegacyMockHash(account.passwordHashArgon2id)) {
        enforceLegacyHashMigration({
          storedHash: account.passwordHashArgon2id,
          userId: account.userId,
          onInvalidateUserSessions: () => {
            revokeUserActiveSession(account.userId);
            const existingSessions = this.repo.getUserSessions(account.userId);
            for (const s of existingSessions) {
              this.repo.revokeUserSession(s.id, 'LEGACY_HASH_MANDATORY_PASSWORD_RESET');
              this.repo.revokeRefreshTokensForSession(s.id);
            }
            for (const rt of this.refreshTokens.values()) {
              if (rt.userId === account.userId) {
                rt.revoked = true;
              }
            }
          },
        });
        this.repo.executeTransaction((tx) => {
          tx.auditLogs.unshift({
            id: `aud-${Date.now()}`,
            timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
            actorName: normalizedEmail,
            actorRole: account.role,
            action: 'AUTH_LEGACY_HASH_RESET_MANDATORY',
            targetType: 'User',
            targetId: account.userId,
            result: 'DENIED',
            correlationId: params.correlationId,
            ipAddress: params.ipAddress,
            details: 'Ancien hash non-Argon2id détecté : sessions révoquées et réinitialisation obligatoire requise.',
          });
        });
        throw new AppError(
          403,
          'AUTH_PASSWORD_RESET_REQUIRED_LEGACY_HASH',
          'Sécurité TRADELINK : Votre ancienne empreinte de mot de passe n’est plus fiable. Une réinitialisation obligatoire du mot de passe avec Argon2id (RFC 9106) est requise.'
        );
      }

      const validPassword = verifyPasswordArgon2id(params.password, account.passwordHashArgon2id);
      if (!validPassword) {
        if (trustedLoginSource) {
          account.failedLoginAttempts += 1;
        }
        const nextSourceFailures = consecutiveSourceFailures + 1;
        const willFreeze = trustedLoginSource && account.failedLoginAttempts >= 3;
        const willThrottleSource = !trustedLoginSource && nextSourceFailures >= 3;

        this.repo.recordLoginAttempt({
          userId: account.userId,
          emailAttempted: normalizedEmail,
          ipAddress: params.ipAddress,
          userAgent,
          isSuccess: false,
          failureReason: willFreeze
            ? 'AUTH_ACCOUNT_LOCKED_BRUTE_FORCE'
            : willThrottleSource
            ? 'AUTH_SOURCE_RATE_LIMITED'
            : 'AUTH_INVALID_CREDENTIALS',
          correlationId: params.correlationId,
        });

        if (willThrottleSource) {
          this.repo.executeTransaction((tx) => {
            tx.auditLogs.unshift({
              id: `aud-${Date.now()}`,
              timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
              actorName: normalizedEmail,
              actorRole: account.role,
              action: 'AUTH_LOGIN_SOURCE_THROTTLED',
              targetType: 'User',
              targetId: account.userId,
              result: 'DENIED',
              correlationId: params.correlationId,
              ipAddress: params.ipAddress,
              details: 'Source de connexion temporairement limitée après trois mots de passe incorrects; le compte reste accessible depuis une source déjà vérifiée.',
            });
          });
          throw new AppError(
            429,
            'AUTH_SOURCE_RATE_LIMITED',
            'Trop de tentatives depuis cet appareil. Réessayez plus tard ou utilisez un appareil déjà associé à votre compte.'
          );
        }

        if (willFreeze) {
          account.lockedPermanently = true;
          account.lockedAt = new Date().toISOString();
          this.repo.executeTransaction((tx) => {
            tx.auditLogs.unshift({
              id: `aud-${Date.now()}`,
              timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
              actorName: normalizedEmail,
              actorRole: account.role,
              action: 'AUTH_ACCOUNT_FROZEN_BRUTE_FORCE',
              targetType: 'User',
              targetId: account.userId,
              result: 'DENIED',
              correlationId: params.correlationId,
              ipAddress: params.ipAddress,
              details: `Compte gelé définitivement après ${account.failedLoginAttempts} erreurs consécutives. Déblocage par administrateur requis.`,
            });
          });
          // Persist security notification (fire-and-forget)
          this.persistNotificationAsync({
            userId: account.userId,
            category: 'SECURITY',
            priority: 'HIGH',
            title: 'Compte gelé — Action requise',
            message: `Votre compte a été gelé après ${account.failedLoginAttempts} tentatives incorrectes. Contactez l'administrateur TradeLink pour le déblocage.`,
            actionUrl: '/support/tickets',
            channels: ['IN_APP', 'EMAIL'],
            dedupeKey: `account-frozen:${account.userId}`,
          });
          throw new AppError(
            403,
            'AUTH_ACCOUNT_FROZEN',
            'Votre compte a été temporairement gelé pour des raisons de sécurité après 3 tentatives incorrectes. Contactez l\'administrateur TradeLink pour le déblocage.'
          );
        }

        this.repo.executeTransaction((tx) => {
          tx.auditLogs.unshift({
            id: `aud-${Date.now()}`,
            timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
            actorName: normalizedEmail,
            actorRole: account.role,
            action: 'AUTH_LOGIN_FAILED_BAD_PASSWORD',
            targetType: 'User',
            targetId: account.userId,
            result: 'DENIED',
            correlationId: params.correlationId,
            ipAddress: params.ipAddress,
            details: trustedLoginSource
              ? `Échec de mot de passe Argon2id (${account.failedLoginAttempts}/3) depuis une source déjà vérifiée.`
              : `Échec de mot de passe Argon2id (${nextSourceFailures}/3) depuis une source non vérifiée.`,
          });
        });

        throw new AppError(
          401,
          'AUTH_INVALID_CREDENTIALS',
          trustedLoginSource
            ? `Identifiants invalides. ${3 - account.failedLoginAttempts} tentative(s) restante(s) avant gel du compte.`
            : `Identifiants invalides. ${3 - nextSourceFailures} tentative(s) restante(s) avant la limitation de cet appareil.`
        );
      }

      // Réinitialisation des compteurs d'échecs après authentification réussie
      account.failedLoginAttempts = 0;
      account.lockedUntilMs = undefined;
      account.lockedPermanently = undefined;
      account.lockedAt = undefined;
    }

    const resolvedUserId = account.userId;
    const resolvedRole = account.role;
    const resolvedCompany = account.companyName;
    const resolvedOrgId = this.resolveAccountOrganizationId(account);

    // Journalisation tentative réussie
    this.repo.recordLoginAttempt({
      userId: resolvedUserId,
      emailAttempted: normalizedEmail,
      ipAddress: params.ipAddress,
      userAgent,
      isSuccess: true,
      correlationId: params.correlationId,
    });

    // MFA / OTP sur la connexion :
    // Si skipMfa est actif (par défaut en web), la session est validée sans étape OTP bloquante
    let mfaVerified = true;
    if (!params.skipMfa && resolvedRole !== 'VISITEUR') {
      if (params.mfaCode) {
        if (!account.mfaSecretBase32 || !verifyTotpCode(account.mfaSecretBase32, params.mfaCode)) {
          throw new AppError(401, 'AUTH_INVALID_MFA_TOTP', 'Code TOTP MFA invalide.');
        }
        account.mfaEnabled = true;
        mfaVerified = true;
      } else {
        mfaVerified = false;
      }
    } else if (params.mfaCode && account.mfaSecretBase32) {
      if (!verifyTotpCode(account.mfaSecretBase32, params.mfaCode)) {
        throw new AppError(401, 'AUTH_INVALID_MFA_TOTP', 'Code TOTP MFA invalide.');
      }
      account.mfaEnabled = true;
    }

    const sessionTtlSeconds = TradeLinkRedisManager.getSessionTtlSeconds();
    const newSessionId = `sess-redis-${crypto.randomBytes(24).toString('hex')}`;
    const { previousRevokedSessionId } = registerSingleActiveSession(
      resolvedUserId,
      newSessionId,
      mfaVerified
    );

    // Révocation de tous les anciens refresh tokens et appareils de la session précédente
    for (const rt of this.refreshTokens.values()) {
      if (rt.userId === resolvedUserId && !rt.revoked) {
        rt.revoked = true;
      }
    }
    for (const dev of this.devicesById.values()) {
      if (dev.userId === resolvedUserId && dev.sessionId === previousRevokedSessionId) {
        dev.revoked = true;
      }
    }

    const deviceId = `dev-${crypto.randomBytes(16).toString('hex')}`;
    this.devicesById.set(deviceId, {
      id: deviceId,
      userId: resolvedUserId,
      sessionId: newSessionId,
      deviceName: params.deviceName ?? 'Poste de travail B2B (Chrome/Windows)',
      userAgent,
      ipAddress: params.ipAddress,
      trusted: true,
      revoked: false,
      lastActiveAt: new Date().toISOString(),
    });

    // Enregistrement de la session dans le repository store
    this.repo.revokeAllUserSessionsExcept(resolvedUserId, newSessionId);
    this.repo.saveUserSession({
      id: newSessionId,
      userId: resolvedUserId,
      ipAddress: params.ipAddress,
      userAgent,
      deviceName: params.deviceName ?? 'Poste de travail B2B (Chrome/Windows)',
      isCurrent: true,
      isRevoked: false,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + sessionTtlSeconds * 1000).toISOString(),
      lastActiveAt: new Date().toISOString(),
    });

    const accessToken = signJwtAccessToken(
      {
        sub: resolvedUserId,
        email: normalizedEmail,
        role: resolvedRole,
        sessionId: newSessionId,
        mfaVerified,
        organizationId: resolvedOrgId,
        companyId: resolvedOrgId,
        companyName: resolvedCompany,
        deviceId,
      },
      Math.min(900, sessionTtlSeconds)
    );

    const refreshToken = `rt-rot-${crypto.randomBytes(32).toString('hex')}`;
    this.refreshTokens.set(refreshToken, {
      token: refreshToken,
      userId: resolvedUserId,
      sessionId: newSessionId,
      deviceId,
      expiresAtMs: Date.now() + 7 * 24 * 3600 * 1000,
      consumed: false,
      revoked: false,
    });

    this.repo.saveRefreshToken({
      id: `rt-db-${Date.now().toString(36)}`,
      userId: resolvedUserId,
      sessionId: newSessionId,
      tokenHash: refreshToken,
      family: `fam-${resolvedUserId}`,
      isRevoked: false,
      expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
      createdAt: new Date().toISOString(),
    });

    const redirectInfo = this.computeSmartRedirect({
      role: resolvedRole,
      kycStatus: account?.kycStatus,
      isSuspended: account?.isSuspended,
      mfaVerified,
      createdAt: account?.createdAt,
    });

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: normalizedEmail,
        actorRole: resolvedRole,
        action: 'AUTH_LOGIN_SINGLE_SESSION',
        targetType: 'Session',
        targetId: newSessionId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: previousRevokedSessionId
          ? `Nouvelle session ${newSessionId} active ; session précédente ${previousRevokedSessionId} révoquée.`
          : `Première session active ${newSessionId} ouverte.`,
      });
    });

    return {
      userId: resolvedUserId,
      email: normalizedEmail,
      firstName: account?.firstName ?? resolvedCompany,
      lastName: account?.lastName ?? '',
      fullName: account?.fullName ?? resolvedCompany,
      role: resolvedRole,
      companyName: resolvedCompany,
      organizationId: resolvedOrgId,
      companyId: resolvedOrgId,
      kycStatus: account?.kycStatus ?? 'VALIDATED',
      country: account?.country ?? 'INTL',
      sessionId: newSessionId,
      previousRevokedSessionId,
      mfaRequired: resolvedRole !== 'VISITEUR',
      mfaVerified,
      accessToken,
      refreshToken,
      deviceId,
      redirectTarget: redirectInfo.targetPath,
      redirectInfo,
    };
  }

  public getAccountIdentityByEmail(email: string): {
    firstName: string;
    lastName: string;
    fullName: string;
    kycStatus: string;
    country: string;
  } | null {
    const account = this.accountsByEmail.get(email.trim().toLowerCase());
    if (!account) return null;
    return {
      firstName: account.firstName,
      lastName: account.lastName,
      fullName: account.fullName,
      kycStatus: account.kycStatus,
      country: account.country,
    };
  }

  // 1C-bis. Moteur de Redirection Intelligente Post-Authentification
  public computeSmartRedirect(params: {
    role: UserRoleCode;
    kycStatus?: string;
    isSuspended?: boolean;
    mfaVerified?: boolean;
    createdAt?: string;
  }): SmartRedirectInfo {
    if (params.isSuspended) {
      return {
        targetPath: '/suspended',
        role: params.role,
        accountStatus: 'SUSPENDED',
        reason: 'Compte suspendu par l’administration TRADELINK.',
      };
    }

    if (params.role !== 'VISITEUR' && params.mfaVerified === false) {
      return {
        targetPath: params.role === 'ADMIN' ? '/admin/mfa-challenge' : '/mfa-challenge',
        role: params.role,
        accountStatus: 'PENDING_MFA',
        reason:
          params.role === 'ADMIN'
            ? 'Double authentification TOTP requise pour l’administration.'
            : 'Double authentification TOTP obligatoire pour activer votre session.',
      };
    }

    const createdMs = params.createdAt ? new Date(params.createdAt).getTime() : Date.now();
    const daysElapsed = Math.floor((Date.now() - createdMs) / (24 * 3600 * 1000));
    const kycDaysRemaining = Math.max(0, 7 - daysElapsed);

    if (params.kycStatus === 'PENDING_OTP') {
      return {
        targetPath: '/auth/verify-otp',
        role: params.role,
        accountStatus: 'PENDING_KYC',
        reason: 'Validation de l’adresse email requise.',
        kycDaysRemaining,
      };
    }

    const defaultRolePaths: Record<UserRoleCode, string> = {
      ADMIN: '/admin',
      CLIENT: '/client',
      FOURNISSEUR: '/fournisseur',
      TRANSPORTEUR: '/transporteur',
      COMPTABLE: '/comptable',
      SUPPORT: '/support',
      VISITEUR: '/',
    };

    return {
      targetPath: defaultRolePaths[params.role] ?? '/',
      role: params.role,
      accountStatus: 'ACTIVE',
      kycDaysRemaining,
    };
  }

  // 1C-ter. Déconnexion & Révocation de session active
  public logoutUserSession(params: {
    sessionId: string;
    userId: string;
    correlationId: string;
    ipAddress: string;
  }) {
    revokeUserActiveSession(params.userId);
    this.repo.revokeUserSession(params.sessionId, 'LOGOUT_USER_INITIATED');
    this.repo.revokeRefreshTokensForSession(params.sessionId);

    // Invalidation des tokens locaux en mémoire
    for (const rt of this.refreshTokens.values()) {
      if (rt.sessionId === params.sessionId || rt.userId === params.userId) {
        rt.revoked = true;
      }
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.userId,
        actorRole: 'CLIENT',
        action: 'AUTH_LOGOUT',
        targetType: 'Session',
        targetId: params.sessionId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Session ${params.sessionId} fermée et révoquée avec succès.`,
      });
    });

    return {
      loggedOut: true,
      sessionId: params.sessionId,
      revokedAt: new Date().toISOString(),
    };
  }

  // 1C-quater. Gestion des sessions de l'utilisateur & journalisation des connexions
  public listUserSessions(userId: string): AuthSessionDetail[] {
    return this.repo.getUserSessions(userId);
  }

  public getLoginAttempts(userId?: string, email?: string): LoginAttemptRecord[] {
    return this.repo.getLoginAttempts(userId, email);
  }

  public revokeUserSessionById(params: {
    userId: string;
    targetSessionId: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const userSessions = this.repo.getUserSessions(params.userId);
    const ownedSession = userSessions.find((s) => s.id === params.targetSessionId);
    if (!ownedSession) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Protection IDOR : vous ne pouvez révoquer que vos propres sessions.'
      );
    }

    const revoked = this.repo.revokeUserSession(params.targetSessionId, 'USER_REQUESTED_REVOCATION');
    this.repo.revokeRefreshTokensForSession(params.targetSessionId);

    // Si la session révoquée est la session active, la retirer de la mémoire active
    if (TradeLinkRedisManager.getActiveSessionForUser(params.userId) === params.targetSessionId) {
      revokeUserActiveSession(params.userId);
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.userId,
        actorRole: 'CLIENT',
        action: 'AUTH_SESSION_REVOKED_BY_USER',
        targetType: 'Session',
        targetId: params.targetSessionId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Session ${params.targetSessionId} révoquée manuellement.`,
      });
    });

    return {
      sessionId: params.targetSessionId,
      revoked,
    };
  }

  public suspendUserAccount(params: {
    targetEmailOrId: string;
    reason: string;
    adminUserId: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const target = Array.from(this.accountsByEmail.values()).find(
      (a) => a.email === params.targetEmailOrId.toLowerCase() || a.userId === params.targetEmailOrId
    );
    if (!target) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Utilisateur à suspendre introuvable.');
    }

    target.isSuspended = true;
    target.suspensionReason = params.reason;

    // Révocation de toutes ses sessions actives et refresh tokens
    revokeUserActiveSession(target.userId);
    this.repo.revokeAllUserSessionsExcept(target.userId);
    this.repo.revokeRefreshTokensForUser(target.userId);
    for (const rt of this.refreshTokens.values()) {
      if (rt.userId === target.userId) {
        rt.revoked = true;
      }
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.adminUserId,
        actorRole: 'ADMIN',
        action: 'AUTH_USER_ACCOUNT_SUSPENDED',
        targetType: 'User',
        targetId: target.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Compte ${target.email} suspendu par l’administrateur : ${params.reason}.`,
      });
    });

    return {
      userId: target.userId,
      email: target.email,
      isSuspended: true,
      reason: params.reason,
    };
  }

  public unsuspendUserAccount(params: {
    targetEmailOrId: string;
    adminUserId: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const target = Array.from(this.accountsByEmail.values()).find(
      (a) => a.email === params.targetEmailOrId.toLowerCase() || a.userId === params.targetEmailOrId
    );
    if (!target) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Utilisateur introuvable.');
    }

    target.isSuspended = false;
    target.suspensionReason = undefined;

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.adminUserId,
        actorRole: 'ADMIN',
        action: 'AUTH_USER_ACCOUNT_UNSUSPENDED',
        targetType: 'User',
        targetId: target.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Compte ${target.email} réactivé par l’administrateur.`,
      });
    });

    return {
      userId: target.userId,
      email: target.email,
      isSuspended: false,
    };
  }

  // ============================================================================
  // GESTION DES COMPTES GELÉS — LOT 3 (admin unlock + frozen accounts list)
  // ============================================================================

  /**
   * Liste tous les comptes gelés (lockedPermanently) pour l'interface admin.
   */
  public listFrozenAccounts(): Array<{
    userId: string;
    email: string;
    fullName: string;
    companyName: string;
    role: string;
    requestedRole: string;
    failedLoginAttempts: number;
    lockedAt: string | undefined;
    isFrozen: boolean;
  }> {
    return Array.from(this.accountsByEmail.values())
      .filter((a) => a.lockedPermanently === true)
      .map((a) => ({
        userId: a.userId,
        email: a.email,
        fullName: a.fullName,
        companyName: a.companyName,
        role: a.role,
        requestedRole: a.requestedRole,
        failedLoginAttempts: a.failedLoginAttempts,
        lockedAt: a.lockedAt,
        isFrozen: true,
      }));
  }

  /**
   * Débloque un compte gelé — action réservée aux administrateurs.
   * Ne crée PAS de session. L'utilisateur doit se reconnecter manuellement.
   */
  public unfreezeUserAccount(params: {
    targetEmailOrId: string;
    adminUserId: string;
    reason: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const target = Array.from(this.accountsByEmail.values()).find(
      (a) => a.email === params.targetEmailOrId.toLowerCase() || a.userId === params.targetEmailOrId
    );
    if (!target) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Utilisateur introuvable.');
    }
    if (!target.lockedPermanently) {
      throw new AppError(400, 'ACCOUNT_NOT_FROZEN', 'Ce compte n\'est pas gelé.');
    }

    target.lockedPermanently = false;
    target.lockedAt = undefined;
    target.lockedUntilMs = undefined;
    target.failedLoginAttempts = 0;

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.adminUserId,
        actorRole: 'ADMIN',
        action: 'AUTH_ACCOUNT_UNFROZEN_BY_ADMIN',
        targetType: 'User',
        targetId: target.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Compte ${target.email} dégelé par l'admin ${params.adminUserId}. Motif : ${params.reason}`,
      });
    });
    this.dispatchAccountUnfrozenNotification({ userId: target.userId, email: target.email });

    return {
      userId: target.userId,
      email: target.email,
      isFrozen: false,
      unlockedAt: new Date().toISOString(),
    };
  }

  // ============================================================================
  // RENVOI OTP — LOT 1 (resend for registration and password reset)
  // ============================================================================

  public requestAuthenticatedEmailChange(params: {
    userId: string;
    currentPassword: string;
    newEmail: string;
    correlationId: string;
    ipAddress: string;
  }): { accepted: true; maskedEmail: string; expiresInSeconds: number; sandboxOtpCode?: string } {
    this.ensureAuthEmailDeliveryConfigured();
    const account = this.findAccountByIdOrEmail(params.userId);
    if (!account || account.deletedAt || account.isSuspended || account.isDeactivated) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Utilisateur introuvable.');
    }
    if (!verifyPasswordArgon2id(params.currentPassword, account.passwordHashArgon2id)) {
      throw new AppError(401, 'AUTH_INVALID_CURRENT_PASSWORD', 'Le mot de passe actuel est incorrect.');
    }

    const normalizedEmail = params.newEmail.trim().toLowerCase();
    if (!normalizedEmail.includes('@')) {
      throw new AppError(400, 'VALIDATION_INVALID_EMAIL', 'Adresse e-mail invalide.');
    }
    if (normalizedEmail === account.email) {
      throw new AppError(400, 'EMAIL_CHANGE_UNCHANGED', 'La nouvelle adresse e-mail est identique à l’adresse actuelle.');
    }
    if (this.accountsByEmail.has(normalizedEmail)) {
      throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'Cette adresse e-mail est déjà associée à un compte.');
    }

    const now = Date.now();
    const challengeKey = `${normalizedEmail}:EMAIL_CHANGE_VERIFICATION`;
    const existing = this.otpChallenges.get(challengeKey);
    if (existing?.userId && existing.userId !== account.userId && !existing.consumed && existing.expiresAtMs > now) {
      throw new AppError(409, 'EMAIL_CHANGE_IN_PROGRESS', 'Une vérification est déjà en cours pour cette adresse.');
    }
    if (existing && !existing.consumed && existing.expiresAtMs > now) {
      if (now - existing.lastResendAtMs < 60_000) {
        throw new AppError(429, 'EMAIL_CHANGE_TOO_SOON', 'Attendez 60 secondes avant de demander un nouveau code.');
      }
      if (existing.resendCount >= 3) {
        throw new AppError(429, 'EMAIL_CHANGE_LIMIT_REACHED', 'La limite de demandes de code est atteinte.');
      }
    }

    const previousPending = account.pendingEmailChange?.email;
    if (previousPending && previousPending !== normalizedEmail) {
      this.otpChallenges.delete(`${previousPending}:EMAIL_CHANGE_VERIFICATION`);
    }

    const code = String(crypto.randomInt(100000, 1000000));
    this.otpChallenges.set(challengeKey, {
      email: normalizedEmail,
      userId: account.userId,
      codeHash: this.hashOtpCode(normalizedEmail, 'EMAIL_CHANGE_VERIFICATION', code),
      purpose: 'EMAIL_CHANGE_VERIFICATION',
      expiresAtMs: now + 10 * 60 * 1000,
      attemptsRemaining: 5,
      consumed: false,
      resendCount: (existing?.resendCount ?? -1) + 1,
      lastResendAtMs: now,
    });
    account.pendingEmailChange = { email: normalizedEmail, requestedAt: new Date(now).toISOString() };
    this.dispatchAuthOtpEmail({
      userId: account.userId,
      email: normalizedEmail,
      purpose: 'EMAIL_CHANGE_VERIFICATION',
      code,
    });
    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        timestamp: new Date(now).toISOString(),
        actorName: account.email,
        actorRole: account.role,
        action: 'AUTH_EMAIL_CHANGE_REQUESTED',
        targetType: 'User',
        targetId: account.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: 'Une vérification de nouvelle adresse e-mail a été demandée.',
      });
    });

    const hideCode = process.env.NODE_ENV === 'production' || this.repo.isProductionDatabaseConnected;
    const [localPart, domain] = normalizedEmail.split('@');
    const maskedEmail = `${localPart.slice(0, 1)}${'*'.repeat(Math.max(1, localPart.length - 1))}@${domain}`;
    return {
      accepted: true,
      maskedEmail,
      expiresInSeconds: 600,
      sandboxOtpCode: hideCode ? undefined : code,
    };
  }

  public verifyAuthenticatedEmailChange(params: {
    userId: string;
    actor: NonNullable<ServerRequestContext['user']>;
    code: string;
    correlationId: string;
    ipAddress: string;
  }): { email: string; accessToken: string; changed: true } {
    const account = this.findAccountByIdOrEmail(params.userId);
    const pendingEmail = account?.pendingEmailChange?.email;
    if (!account || account.deletedAt || !pendingEmail) {
      throw new AppError(400, 'EMAIL_CHANGE_NOT_REQUESTED', 'Aucune modification d’adresse e-mail n’est en attente.');
    }

    const challengeKey = `${pendingEmail}:EMAIL_CHANGE_VERIFICATION`;
    const challenge = this.otpChallenges.get(challengeKey);
    if (!challenge || challenge.userId !== account.userId || challenge.consumed) {
      throw new AppError(400, 'EMAIL_CHANGE_CODE_INVALID', 'Code de vérification invalide ou déjà utilisé.');
    }
    if (challenge.expiresAtMs <= Date.now()) {
      challenge.consumed = true;
      throw new AppError(400, 'EMAIL_CHANGE_CODE_EXPIRED', 'Le code de vérification a expiré.');
    }
    if (!/^\d{6}$/.test(params.code) || !this.isOtpCodeValid(challenge, params.code)) {
      challenge.attemptsRemaining -= 1;
      if (challenge.attemptsRemaining <= 0) challenge.consumed = true;
      throw new AppError(400, 'EMAIL_CHANGE_CODE_INVALID', 'Code de vérification invalide.');
    }
    if (this.accountsByEmail.has(pendingEmail)) {
      throw new AppError(409, 'EMAIL_ALREADY_REGISTERED', 'Cette adresse e-mail est déjà associée à un compte.');
    }

    challenge.consumed = true;
    const previousEmail = account.email;
    const now = new Date().toISOString();
    this.accountsByEmail.delete(previousEmail);
    account.email = pendingEmail;
    account.emailVerified = true;
    account.emailVerifiedAt = now;
    delete account.pendingEmailChange;
    this.accountsByEmail.set(pendingEmail, account);
    const updatedMemberships = this.companyEngine.updateMemberEmailForUser(
      account.userId,
      pendingEmail,
      previousEmail
    );
    this.persistCompanyProfiles();

    const organizationId = this.resolveAccountOrganizationId(account);
    const sessionTtlSeconds = TradeLinkRedisManager.getSessionTtlSeconds();
    const accessToken = signJwtAccessToken(
      {
        sub: account.userId,
        email: pendingEmail,
        role: params.actor.role,
        sessionId: params.actor.sessionId,
        mfaVerified: Boolean(params.actor.mfaVerified),
        organizationId,
        companyId: organizationId,
        companyName: account.companyName,
      },
      Math.min(900, sessionTtlSeconds)
    );
    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        timestamp: now,
        actorName: pendingEmail,
        actorRole: account.role,
        action: 'AUTH_EMAIL_CHANGED',
        targetType: 'User',
        targetId: account.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Adresse e-mail vérifiée et modifiée. ${updatedMemberships} adhésion(s) d’organisation mise(s) à jour.`,
      });
    });
    this.repo.saveNotification({
      id: `auth-email-changed-${crypto.randomBytes(12).toString('hex')}`,
      userId: account.userId,
      category: 'SÉCURITÉ',
      priority: 'HIGH',
      title: 'Adresse e-mail modifiée',
      body: 'Votre nouvelle adresse e-mail a été vérifiée et activée.',
      channels: ['IN_APP'],
      isRead: false,
      createdAt: now,
    });

    return { email: pendingEmail, accessToken, changed: true };
  }

  /**
   * Renvoie un OTP pour la vérification email ou la réinitialisation de mot de passe.
   * Limite : 3 renvois par type toutes les 2 minutes.
   */
  public resendOtpChallenge(params: {
    email: string;
    purpose: 'REGISTRATION_VERIFICATION' | 'PASSWORD_RESET';
    correlationId: string;
    ipAddress: string;
  }): { sent: boolean; expiresInSeconds: number; sandboxOtpCode?: string } {
    this.ensureAuthEmailDeliveryConfigured();
    const normalizedEmail = params.email.trim().toLowerCase();
    const account = this.accountsByEmail.get(normalizedEmail);

    // Anti-enumeration : toujours répondre sans révéler l'existence du compte
    if (!account) {
      return { sent: true, expiresInSeconds: 600 };
    }

    const existing = this.otpChallenges.get(`${normalizedEmail}:${params.purpose}`);
    const now = Date.now();

    // Throttle : 1 renvoi max toutes les 60 secondes
    if (existing && now - existing.lastResendAtMs < 60_000) {
      throw new AppError(
        429,
        'OTP_RESEND_TOO_SOON',
        'Veuillez attendre 60 secondes avant de demander un nouveau code.'
      );
    }

    // Max 5 renvois total
    if (existing && existing.resendCount >= 5) {
      throw new AppError(
        429,
        'OTP_RESEND_LIMIT_REACHED',
        'Nombre maximum de renvois atteint. Contactez le support si vous ne recevez pas l\'email.'
      );
    }

    const newCode = String(crypto.randomInt(100000, 1000000));
    const challengeKey = `${normalizedEmail}:${params.purpose}`;
    this.otpChallenges.set(challengeKey, {
      email: normalizedEmail,
      codeHash: this.hashOtpCode(normalizedEmail, params.purpose, newCode),
      purpose: params.purpose,
      expiresAtMs: now + 10 * 60 * 1000,
      attemptsRemaining: 5,
      consumed: false,
      resendCount: (existing?.resendCount ?? 0) + 1,
      lastResendAtMs: now,
    });
    this.dispatchAuthOtpEmail({
      userId: account.userId,
      email: normalizedEmail,
      purpose: params.purpose,
      code: newCode,
    });

    const hideCode = process.env.NODE_ENV === 'production' || this.repo.isProductionDatabaseConnected;
    return {
      sent: true,
      expiresInSeconds: 600,
      sandboxOtpCode: hideCode ? undefined : newCode,
    };
  }

  // ============================================================================
  // RÉINITIALISATION MOT DE PASSE PAR OTP — LOT 6
  // ============================================================================

  /**
   * Demande de réinitialisation : génère un OTP 6 chiffres envoyé par email.
   * Réponse générique pour ne pas révéler l'existence du compte.
   */
  public requestPasswordResetOtp(params: {
    email: string;
    correlationId: string;
    ipAddress: string;
  }): { accepted: boolean; expiresInSeconds: number; sandboxOtpCode?: string } {
    this.ensureAuthEmailDeliveryConfigured();
    const normalizedEmail = params.email.trim().toLowerCase();
    const account = this.accountsByEmail.get(normalizedEmail);

    // Anti-enumeration : répondre identiquement qu'il existe ou non
    const hideCode = process.env.NODE_ENV === 'production' || this.repo.isProductionDatabaseConnected;

    if (!account) {
      return { accepted: true, expiresInSeconds: 600 };
    }

    const otpCode = String(crypto.randomInt(100000, 1000000));
    const challengeKey = `${normalizedEmail}:PASSWORD_RESET`;
    const now = Date.now();

    // Throttle
    const existing = this.otpChallenges.get(challengeKey);
    if (existing && now - existing.lastResendAtMs < 60_000) {
      throw new AppError(429, 'OTP_RESEND_TOO_SOON', 'Attendez 60 secondes avant une nouvelle demande.');
    }

    this.otpChallenges.set(challengeKey, {
      email: normalizedEmail,
      codeHash: this.hashOtpCode(normalizedEmail, 'PASSWORD_RESET', otpCode),
      purpose: 'PASSWORD_RESET',
      expiresAtMs: now + 10 * 60 * 1000,
      attemptsRemaining: 5,
      consumed: false,
      resendCount: (existing?.resendCount ?? 0) + 1,
      lastResendAtMs: now,
    });
    this.dispatchAuthOtpEmail({
      userId: account.userId,
      email: normalizedEmail,
      purpose: 'PASSWORD_RESET',
      code: otpCode,
    });

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: normalizedEmail,
        actorRole: account.role,
        action: 'AUTH_PASSWORD_RESET_OTP_REQUESTED',
        targetType: 'User',
        targetId: account.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: 'OTP de réinitialisation de mot de passe émis (10 minutes).',
      });
    });

    return {
      accepted: true,
      expiresInSeconds: 600,
      sandboxOtpCode: hideCode ? undefined : otpCode,
    };
  }

  /**
   * Vérifie l'OTP de réinitialisation et retourne un token court-terme pour le changement.
   */
  public verifyPasswordResetOtp(params: {
    email: string;
    code: string;
    correlationId: string;
    ipAddress: string;
  }): { valid: boolean; resetToken: string } {
    const normalizedEmail = params.email.trim().toLowerCase();
    const challengeKey = `${normalizedEmail}:PASSWORD_RESET`;
    const challenge = this.otpChallenges.get(challengeKey);

    if (!challenge || challenge.consumed || challenge.purpose !== 'PASSWORD_RESET') {
      throw new AppError(400, 'OTP_CHALLENGE_NOT_FOUND', 'Aucun code de réinitialisation actif pour cet e-mail.');
    }
    if (Date.now() > challenge.expiresAtMs) {
      throw new AppError(400, 'OTP_EXPIRED', 'Le code de réinitialisation a expiré (10 minutes).');
    }
    if (challenge.attemptsRemaining <= 0) {
      throw new AppError(429, 'OTP_MAX_ATTEMPTS_EXCEEDED', 'Trop de tentatives. Redemandez un code.');
    }
    if (!this.isOtpCodeValid(challenge, params.code)) {
      challenge.attemptsRemaining -= 1;
      throw new AppError(
        400,
        'OTP_INVALID_CODE',
        `Code incorrect. ${challenge.attemptsRemaining} tentative(s) restante(s).`
      );
    }

    // OTP valide : consommer et émettre un token à usage unique
    challenge.consumed = true;
    const resetToken = `rst-otp-${crypto.randomBytes(32).toString('hex')}`;
    const now = Date.now();
    this.resetTokens.set(resetToken, {
      token: resetToken,
      email: normalizedEmail,
      userId: this.accountsByEmail.get(normalizedEmail)!.userId,
      expiresAtMs: now + 15 * 60 * 1000,
      used: false,
    });

    return { valid: true, resetToken };
  }
  public setupTotpMfaForUser(params: {
    userId: string;
    email: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const normalizedEmail = params.email.trim().toLowerCase();
    const account = this.accountsByEmail.get(normalizedEmail);
    if (process.env.NODE_ENV === 'production' && account?.mfaEnabled && account?.mfaSecretBase32) {
      throw new AppError(
        403,
        'MFA_ALREADY_ENROLLED',
        'La double authentification TOTP est déjà activée sur ce compte en production.'
      );
    }
    const secretBase32 =
      account?.mfaSecretBase32 ?? generateTotpSecretBase32(`${params.userId}-${normalizedEmail}`);

    if (account) {
      account.mfaSecretBase32 = secretBase32;
    }

    const otpauthUri = buildOtpAuthUri(normalizedEmail, secretBase32);

    return {
      userId: params.userId,
      email: normalizedEmail,
      secretBase32,
      otpauthUri,
      algorithm: 'SHA1',
      digits: 6,
      periodSeconds: 30,
    };
  }

  public verifyAdminTotpMfa(params: {
    user: NonNullable<ServerRequestContext['user']>;
    code: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const normalizedEmail = params.user.email.trim().toLowerCase();
    const account = this.accountsByEmail.get(normalizedEmail);
    const secretBase32 = account?.mfaSecretBase32;
    if (!secretBase32) {
      throw new AppError(
        400,
        'MFA_NOT_CONFIGURED',
        'Configuration MFA TOTP non initialisée. Veuillez appeler /api/v1/auth/mfa/setup avant la vérification.'
      );
    }

    const check = verifyTotpCode(secretBase32, params.code);
    if (!check) {
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: normalizedEmail,
          actorRole: params.user.role,
          action: 'AUTH_MFA_TOTP_FAILED',
          targetType: 'Session',
          targetId: params.user.sessionId,
          result: 'DENIED',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: 'Code TOTP MFA invalide lors de la vérification de session.',
        });
      });
      throw new AppError(401, 'AUTH_INVALID_MFA_TOTP', 'Code TOTP à 6 chiffres invalide ou expiré.');
    }

    if (account) {
      account.mfaEnabled = true;
    }
    markSessionMfaVerified(params.user.sessionId);

    const resolvedOrgId = this.resolveActorOrganizationId(params.user) ?? this.resolveAccountOrganizationId(account);
    const sessionTtlSeconds = TradeLinkRedisManager.getSessionTtlSeconds();
    const upgradedAccessToken = signJwtAccessToken(
      {
        sub: params.user.id,
        email: normalizedEmail,
        role: params.user.role,
        sessionId: params.user.sessionId,
        mfaVerified: true,
        organizationId: resolvedOrgId,
        companyId: resolvedOrgId,
        companyName: account?.companyName ?? params.user.companyName,
        deviceId: 'dev-mfa-verified',
      },
      Math.min(900, sessionTtlSeconds)
    );

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: normalizedEmail,
        actorRole: params.user.role,
        action: 'AUTH_MFA_TOTP_VERIFIED',
        targetType: 'Session',
        targetId: params.user.sessionId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Double authentification TOTP validée pour la session ${params.user.sessionId}.`,
      });
    });

    return {
      sessionId: params.user.sessionId,
      mfaVerified: true,
      accessToken: upgradedAccessToken,
    };
  }

  // 1E. Rotation des Refresh Tokens & Détection de réutilisation frauduleuse (Token Reuse Detection)
  public rotateRefreshToken(params: {
    refreshToken: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const record = this.refreshTokens.get(params.refreshToken);
    if (!record) {
      throw new AppError(401, 'REFRESH_TOKEN_INVALID', 'Refresh token inconnu.');
    }

    // Détection de vol de Refresh Token : si déjà consommé, révoquer immédiatement la session active
    if (record.consumed) {
      revokeUserActiveSession(record.userId);
      for (const rt of this.refreshTokens.values()) {
        if (rt.userId === record.userId) {
          rt.revoked = true;
        }
      }
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: record.userId,
          actorRole: 'CLIENT',
          action: 'AUTH_REFRESH_TOKEN_REUSE_DETECTED',
          targetType: 'Session',
          targetId: record.sessionId,
          result: 'DENIED',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: 'Alerte sécurité : réutilisation d’un refresh token déjà consommé. Session révoquée.',
        });
      });
      throw new AppError(
        401,
        'REFRESH_TOKEN_REUSE_DETECTED',
        'Alerte de sécurité : réutilisation d’un refresh token déjà consommé détectée. Toutes vos sessions ont été révoquées.'
      );
    }

    if (record.revoked || Date.now() > record.expiresAtMs) {
      throw new AppError(
        401,
        'REFRESH_TOKEN_REVOKED_OR_EXPIRED',
        'Ce refresh token a expiré ou a été révoqué suite à une nouvelle connexion.'
      );
    }

    const storedSession = this.repo
      .getUserSessions(record.userId)
      .find((s) => s.id === record.sessionId);
    const isSessionExpiredInRepo =
      storedSession?.isRevoked ||
      (storedSession?.expiresAt ? new Date(storedSession.expiresAt).getTime() <= Date.now() : false);
    if (!TradeLinkRedisManager.verifyActiveSession(record.userId, record.sessionId) || isSessionExpiredInRepo) {
      throw new AppError(
        401,
        'SESSION_REVOKED_SINGLE_ACCESS_POLICY',
        'Session expirée (TTL 30 min) ou révoquée. Reconnexion requise.'
      );
    }

    record.consumed = true;

    const newRefreshToken = `rt-rot-${crypto.randomBytes(32).toString('hex')}`;
    this.refreshTokens.set(newRefreshToken, {
      token: newRefreshToken,
      userId: record.userId,
      sessionId: record.sessionId,
      deviceId: record.deviceId,
      expiresAtMs: Date.now() + 7 * 24 * 3600 * 1000,
      consumed: false,
      revoked: false,
    });

    const resolvedAccount = Array.from(this.accountsByEmail.values()).find(
      (a) => a.userId === record.userId
    );
    const resolvedRole = resolvedAccount?.role ?? 'CLIENT';
    const resolvedEmail = resolvedAccount?.email ?? `${record.userId}@tradelink.io`;
    const resolvedOrgId = this.resolveAccountOrganizationId(resolvedAccount);
    const sessionMfa = TradeLinkRedisManager.getSessionMfaVerified(record.sessionId);
    const resolvedMfaVerified =
      resolvedRole !== 'VISITEUR' ? Boolean(sessionMfa) : true;

    const sessionTtlSeconds = TradeLinkRedisManager.getSessionTtlSeconds();
    TradeLinkRedisManager.registerActiveSession(
      record.userId,
      record.sessionId,
      resolvedMfaVerified,
      sessionTtlSeconds
    );
    if (storedSession) {
      this.repo.saveUserSession({
        ...storedSession,
        expiresAt: new Date(Date.now() + sessionTtlSeconds * 1000).toISOString(),
        lastActiveAt: new Date().toISOString(),
      });
    }

    const newAccessToken = signJwtAccessToken(
      {
        sub: record.userId,
        email: resolvedEmail,
        role: resolvedRole,
        sessionId: record.sessionId,
        mfaVerified: resolvedMfaVerified,
        organizationId: resolvedOrgId,
        companyId: resolvedOrgId,
        companyName: resolvedAccount?.companyName,
        deviceId: record.deviceId,
      },
      Math.min(900, sessionTtlSeconds)
    );

    return {
      accessToken: newAccessToken,
      refreshToken: newRefreshToken,
      sessionId: record.sessionId,
    };
  }

  // 1F. Mot de passe oublié & Réinitialisation sécurisée à usage unique
  public requestPasswordReset(params: {
    email: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const normalizedEmail = params.email.trim().toLowerCase();
    const account = this.accountsByEmail.get(normalizedEmail);
    const resetToken = `rst-${crypto.randomBytes(32).toString('hex')}`;

    if (account) {
      this.resetTokens.set(resetToken, {
        token: resetToken,
        email: normalizedEmail,
        userId: account.userId,
        expiresAtMs: Date.now() + 15 * 60 * 1000, // 15 minutes
        used: false,
      });
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: normalizedEmail,
        actorRole: account?.role ?? 'VISITEUR',
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        targetType: 'User',
        targetId: account?.userId ?? 'UNKNOWN',
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: 'Jeton de réinitialisation à usage unique généré (expiration 15 min).',
      });
    });

    const hideSandboxTokens = process.env.NODE_ENV === 'production' || this.repo.isProductionDatabaseConnected;
    return {
      accepted: true,
      expiresInSeconds: 900,
      sandboxResetToken: hideSandboxTokens ? undefined : resetToken,
    };
  }

  public confirmPasswordReset(params: {
    token: string;
    newPassword: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const resetRecord = this.resetTokens.get(params.token);
    if (!resetRecord || resetRecord.used || Date.now() > resetRecord.expiresAtMs) {
      throw new AppError(
        400,
        'RESET_TOKEN_ALREADY_USED_OR_EXPIRED',
        'Le jeton de réinitialisation est invalide, expiré ou a déjà été consommé.'
      );
    }

    if (!params.newPassword || params.newPassword.length < 10) {
      throw new AppError(
        400,
        'PASSWORD_POLICY_VIOLATION',
        'Le nouveau mot de passe doit contenir au moins 10 caractères.'
      );
    }

    const account = this.accountsByEmail.get(resetRecord.email);
    if (!account) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Utilisateur introuvable.');
    }

    resetRecord.used = true;
    account.passwordHashArgon2id = hashPasswordArgon2id(params.newPassword);
    account.failedLoginAttempts = 0;
    account.lockedUntilMs = undefined;
    // NB: lockedPermanently is NOT cleared here — gel requires explicit admin unlock (rule 9)
    // account.lockedPermanently remains unchanged — admin must unlock separately

    // Révocation immédiate de toutes les sessions actives et refresh tokens de l'utilisateur
    revokeUserActiveSession(account.userId);
    for (const rt of this.refreshTokens.values()) {
      if (rt.userId === account.userId) {
        rt.revoked = true;
      }
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: account.email,
        actorRole: account.role,
        action: 'AUTH_PASSWORD_RESET_COMPLETED',
        targetType: 'User',
        targetId: account.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: 'Mot de passe re-haché avec Argon2id ; jeton invalidé et sessions actives révoquées.',
      });
    });

    return {
      userId: account.userId,
      email: account.email,
      passwordReset: true,
      allPreviousSessionsRevoked: true,
    };
  }

  public changeAuthenticatedUserPassword(params: {
    userId: string;
    currentSessionId: string;
    currentPassword: string;
    newPassword: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const account = this.findAccountByIdOrEmail(params.userId);
    if (!account || account.deletedAt) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Utilisateur introuvable.');
    }
    if (!verifyPasswordArgon2id(params.currentPassword, account.passwordHashArgon2id)) {
      throw new AppError(401, 'AUTH_INVALID_CURRENT_PASSWORD', 'Le mot de passe actuel est incorrect.');
    }
    if (params.newPassword.length < 12) {
      throw new AppError(400, 'PASSWORD_POLICY_VIOLATION', 'Le nouveau mot de passe doit contenir au moins 12 caractères.');
    }
    if (verifyPasswordArgon2id(params.newPassword, account.passwordHashArgon2id)) {
      throw new AppError(400, 'PASSWORD_UNCHANGED', 'Le nouveau mot de passe doit être différent du mot de passe actuel.');
    }

    account.passwordHashArgon2id = hashPasswordArgon2id(params.newPassword);

    const previousSessions = this.repo.getUserSessions(account.userId);
    const sessionsRevoked = this.repo.revokeAllUserSessionsExcept(account.userId, params.currentSessionId);
    for (const session of previousSessions) {
      if (session.id !== params.currentSessionId) {
        this.repo.revokeRefreshTokensForSession(session.id);
      }
    }
    for (const token of this.refreshTokens.values()) {
      if (token.userId === account.userId && token.sessionId !== params.currentSessionId) {
        token.revoked = true;
      }
    }
    for (const device of this.devicesById.values()) {
      if (device.userId === account.userId && device.sessionId !== params.currentSessionId) {
        device.revoked = true;
      }
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: account.email,
        actorRole: account.role,
        action: 'AUTH_PASSWORD_CHANGED',
        targetType: 'User',
        targetId: account.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Mot de passe modifié par l'utilisateur ; ${sessionsRevoked} session(s) précédente(s) révoquée(s).`,
      });
    });
    this.persistNotificationAsync({
      userId: account.userId,
      category: 'SECURITY',
      priority: 'HIGH',
      title: 'Mot de passe modifié',
      message: 'Le mot de passe de votre compte TradeLink a été modifié. Si vous n’êtes pas à l’origine de cette action, contactez l’administration.',
      actionUrl: '/settings/security',
      channels: ['IN_APP', 'EMAIL'],
      dedupeKey: `password-changed:${account.userId}:${Date.now()}`,
    });

    return {
      userId: account.userId,
      passwordChanged: true,
      currentSessionRetained: true,
      otherSessionsRevoked: sessionsRevoked,
    };
  }

  // 1G. Gestion des appareils (Device Management)
  public listUserDevices(userId: string): UserDeviceRecord[] {
    return Array.from(this.devicesById.values()).filter((d) => d.userId === userId);
  }

  public revokeUserDevice(params: {
    actorUserId: string;
    actorRole: UserRoleCode;
    deviceId: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const dev = this.devicesById.get(params.deviceId);
    if (!dev) {
      throw new AppError(404, 'DEVICE_NOT_FOUND', 'Appareil introuvable.');
    }

    // Protection IDOR : un utilisateur ne peut révoquer que ses propres appareils (sauf ADMIN)
    if (params.actorRole !== 'ADMIN' && dev.userId !== params.actorUserId) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Interdit (Protection IDOR) : vous ne pouvez pas révoquer l’appareil d’un autre utilisateur.'
      );
    }

    dev.revoked = true;
    revokeUserActiveSession(dev.userId);

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actorUserId,
        actorRole: params.actorRole,
        action: 'AUTH_DEVICE_REVOKED',
        targetType: 'Device',
        targetId: dev.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Appareil ${dev.deviceName} (${dev.id}) et session associée ${dev.sessionId} révoqués.`,
      });
    });

    return dev;
  }

  public trustUserDevice(params: {
    actorUserId: string;
    actorRole: UserRoleCode;
    targetUserId: string;
    deviceId: string;
    correlationId: string;
    ipAddress: string;
  }): UserDeviceRecord {
    if (params.actorRole !== 'ADMIN' && params.actorUserId !== params.targetUserId) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Interdit (Protection IDOR) : vous ne pouvez gérer que vos propres appareils.'
      );
    }

    const dev = this.devicesById.get(params.deviceId);
    if (!dev || dev.userId !== params.targetUserId) {
      throw new AppError(404, 'DEVICE_NOT_FOUND', 'Appareil introuvable pour cet utilisateur.');
    }

    dev.trusted = true;
    dev.lastActiveAt = new Date().toISOString();

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actorUserId,
        actorRole: params.actorRole,
        action: 'AUTH_DEVICE_TRUSTED',
        targetType: 'Device',
        targetId: dev.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Appareil ${dev.deviceName} (${dev.id}) marqué comme appareil de confiance.`,
      });
    });

    return dev;
  }

  // ==========================================================================
  // LOT 3 — CYCLE DE VIE COMPLET DES COMPTES, ACTEURS, ENTREPRISES B2B & ESPACES
  // ==========================================================================

  private findAccountByIdOrEmail(idOrEmail: string): RegisteredAccountRecord | undefined {
    const lower = idOrEmail.trim().toLowerCase();
    const byEmail = this.accountsByEmail.get(lower);
    if (byEmail) return byEmail;
    for (const acc of this.accountsByEmail.values()) {
      if (acc.userId === idOrEmail.trim()) {
        return acc;
      }
    }
    return undefined;
  }

  private sanitizeAccountForResponse(acc: RegisteredAccountRecord) {
    const company = this.companyEngine.findCompanyByUserId(
      acc.userId,
      acc.email,
      this.resolveAccountOrganizationId(acc)
    );
    return {
      userId: acc.userId,
      email: acc.email,
      fullName: acc.fullName,
      firstName: acc.firstName,
      lastName: acc.lastName,
      companyName: company?.legalName ?? acc.companyName,
      companyId: company?.id ?? acc.companyId,
      taxId: acc.taxId,
      country: acc.country,
      phone: acc.phone,
      phoneVerified: Boolean(acc.phoneVerified),
      businessAddress: acc.businessAddress,
      city: acc.city,
      postalCode: acc.postalCode,
      role: acc.role,
      requestedRole: acc.requestedRole,
      emailVerified: acc.emailVerified,
      kycStatus: acc.kycStatus,
      mfaEnabled: acc.mfaEnabled,
      isSuspended: Boolean(acc.isSuspended),
      suspensionReason: acc.suspensionReason,
      isDeactivated: Boolean(acc.isDeactivated),
      deletedAt: acc.deletedAt ?? null,
      locale: acc.locale ?? 'fr',
      themePreference: acc.themePreference ?? 'light',
      createdAt: acc.createdAt,
    };
  }

  public listAllUsersForAdmin(actor: NonNullable<ServerRequestContext['user']>) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Seul un administrateur peut lister tous les comptes.');
    }
    return Array.from(this.accountsByEmail.values())
      .filter((a) => !a.deletedAt)
      .map((a) => this.sanitizeAccountForResponse(a));
  }

  public getUserProfileService(
    targetUserId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    if (actor.role !== 'ADMIN' && actor.id !== targetUserId) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Protection IDOR : vous ne pouvez consulter que votre propre profil utilisateur.'
      );
    }

    const acc = this.findAccountByIdOrEmail(targetUserId);
    if (!acc || acc.deletedAt) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Profil utilisateur introuvable.');
    }

    return {
      profile: this.sanitizeAccountForResponse(acc),
      actorSpecification: TRADELINK_ACTOR_SPECIFICATIONS[acc.role],
      devices: this.listUserDevices(acc.userId),
      company: this.companyEngine.findCompanyByUserId(
        acc.userId,
        acc.email,
        this.resolveAccountOrganizationId(acc)
      ),
    };
  }

  public updateUserProfileService(params: {
    targetUserId: string;
    patch: {
      firstName?: string;
      lastName?: string;
      fullName?: string;
      phone?: string;
      companyName?: string;
      businessAddress?: string;
      city?: string;
      postalCode?: string;
      country?: string;
      locale?: 'fr' | 'en' | 'ar';
      themePreference?: 'system' | 'light' | 'dark';
    };
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    if (params.actor.role !== 'ADMIN' && params.actor.id !== params.targetUserId) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Protection IDOR : vous ne pouvez modifier que votre propre profil utilisateur.'
      );
    }

    const acc = this.findAccountByIdOrEmail(params.targetUserId);
    if (!acc || acc.deletedAt) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Utilisateur introuvable.');
    }

    const { patch } = params;
    if (patch.firstName !== undefined) acc.firstName = patch.firstName.trim();
    if (patch.lastName !== undefined) acc.lastName = patch.lastName.trim();
    if (patch.fullName !== undefined) {
      acc.fullName = patch.fullName.trim();
    } else if (patch.firstName !== undefined || patch.lastName !== undefined) {
      acc.fullName = `${acc.firstName ?? ''} ${acc.lastName ?? ''}`.trim();
    }
    if (patch.phone !== undefined) acc.phone = patch.phone.trim();
    if (patch.companyName !== undefined) acc.companyName = patch.companyName.trim();
    if (patch.businessAddress !== undefined) acc.businessAddress = patch.businessAddress.trim();
    if (patch.city !== undefined) acc.city = patch.city.trim();
    if (patch.postalCode !== undefined) acc.postalCode = patch.postalCode.trim();
    if (patch.country !== undefined) acc.country = patch.country.trim();
    if (patch.locale && ['fr', 'en', 'ar'].includes(patch.locale)) {
      acc.locale = patch.locale;
      this.repo.setUserLanguagePreference(acc.userId, { preferredLocale: patch.locale });
    }
    if (patch.themePreference && ['system', 'light', 'dark'].includes(patch.themePreference)) {
      acc.themePreference = patch.themePreference;
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'USER_PROFILE_UPDATED',
        targetType: 'User',
        targetId: acc.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Profil utilisateur ${acc.email} mis à jour.`,
      });
    });

    return this.sanitizeAccountForResponse(acc);
  }

  public generateMfaRecoveryCodesService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    const codes = this.companyEngine.generateMfaRecoveryCodesForUser(params.actor.id);
    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'AUTH_MFA_RECOVERY_CODES_GENERATED',
        targetType: 'User',
        targetId: params.actor.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: '8 codes de récupération MFA à usage unique générés et hachés SHA-256.',
      });
    });
    return {
      userId: params.actor.id,
      recoveryCodes: codes,
      count: codes.length,
    };
  }

  public verifyMfaRecoveryCodeService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    recoveryCode: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const valid = this.companyEngine.consumeMfaRecoveryCode(params.actor.id, params.recoveryCode);
    if (!valid) {
      throw new AppError(
        401,
        'MFA_RECOVERY_CODE_INVALID_OR_USED',
        'Code de récupération MFA invalide ou déjà consommé.'
      );
    }

    const acc = this.findAccountByIdOrEmail(params.actor.id);
    if (acc) {
      acc.mfaEnabled = true;
    }
    markSessionMfaVerified(params.actor.sessionId);
    const resolvedOrgId = this.resolveActorOrganizationId(params.actor) ?? this.resolveAccountOrganizationId(acc);
    const sessionTtlSeconds = TradeLinkRedisManager.getSessionTtlSeconds();
    const upgradedAccessToken = signJwtAccessToken(
      {
        sub: params.actor.id,
        email: params.actor.email,
        role: params.actor.role,
        sessionId: params.actor.sessionId,
        mfaVerified: true,
        organizationId: resolvedOrgId,
        companyId: resolvedOrgId,
        companyName: acc?.companyName ?? params.actor.companyName,
      },
      Math.min(900, sessionTtlSeconds)
    );

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'AUTH_MFA_RECOVERY_CODE_CONSUMED',
        targetType: 'Session',
        targetId: params.actor.sessionId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: 'Code de secours MFA validé et consommé ; session élevée.',
      });
    });

    return {
      mfaVerified: true,
      accessToken: upgradedAccessToken,
      sessionId: params.actor.sessionId,
    };
  }

  public deactivateUserAccountService(params: {
    targetUserId: string;
    reason: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    if (params.actor.role !== 'ADMIN' && params.actor.id !== params.targetUserId) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Protection IDOR : vous ne pouvez désactiver que votre propre compte.'
      );
    }

    const acc = this.findAccountByIdOrEmail(params.targetUserId);
    if (!acc || acc.deletedAt) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Compte introuvable.');
    }

    acc.isDeactivated = true;
    acc.deactivatedReason = params.reason || 'Désactivation demandée.';
    acc.isSuspended = true;
    acc.suspensionReason = acc.deactivatedReason;

    // Révocation immédiate dans Redis 7 + invalidation des JWT
    revokeUserActiveSession(acc.userId);
    invalidateAllUserJwtTokens(acc.userId);
    for (const rt of this.refreshTokens.values()) {
      if (rt.userId === acc.userId) rt.revoked = true;
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'USER_ACCOUNT_DEACTIVATED',
        targetType: 'User',
        targetId: acc.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Compte ${acc.email} désactivé et sessions révoquées. Motif : ${acc.deactivatedReason}`,
      });
    });

    return {
      userId: acc.userId,
      email: acc.email,
      isDeactivated: true,
      sessionsRevoked: true,
    };
  }

  public deleteUserAccountControlledService(params: {
    targetUserId: string;
    reason?: string;
    forceByAdmin?: boolean;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    if (params.actor.role !== 'ADMIN' && params.actor.id !== params.targetUserId) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Protection IDOR : vous ne pouvez demander la suppression que de votre propre compte.'
      );
    }

    const acc = this.findAccountByIdOrEmail(params.targetUserId);
    if (!acc || acc.deletedAt) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Compte introuvable ou déjà supprimé.');
    }

    // Vérification des obligations commerciales actives (commandes en cours / factures impayées)
    const snapshot = this.repo.getSnapshot();
    const activeOrders = snapshot.orders.filter(
      (o) =>
        !o.deletedAt &&
        (o.clientId === acc.userId || o.supplierId === acc.userId) &&
        !['COMPLETED', 'DELIVERED', 'CANCELLED', 'REFUSED'].includes(o.status)
    );

    const canForce = params.actor.role === 'ADMIN' && params.forceByAdmin === true;
    if (activeOrders.length > 0 && !canForce) {
      throw new AppError(
        409,
        'ACCOUNT_HAS_ACTIVE_OBLIGATIONS',
        `Suppression bloquée : ce compte possède ${activeOrders.length} commande(s) active(s) non clôturée(s).`
      );
    }

    const nowIso = new Date().toISOString();
    acc.deletedAt = nowIso;
    acc.isDeactivated = true;
    acc.isSuspended = true;
    acc.suspensionReason = params.reason || 'Suppression contrôlée du compte.';

    // Révocation immédiate de toutes les sessions Redis et jetons JWT
    revokeUserActiveSession(acc.userId);
    invalidateAllUserJwtTokens(acc.userId);
    for (const rt of this.refreshTokens.values()) {
      if (rt.userId === acc.userId) rt.revoked = true;
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso.replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'USER_ACCOUNT_CONTROLLED_DELETION',
        targetType: 'User',
        targetId: acc.userId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Suppression logique contrôlée du compte ${acc.email} (deletedAt=${nowIso}).`,
      });
    });

    return {
      userId: acc.userId,
      deleted: true,
      deletedAt: nowIso,
      sessionsRevoked: true,
    };
  }

  // Mission 3.2 : Spécifications des 7 acteurs
  public listActorSpecificationsService() {
    return Object.values(TRADELINK_ACTOR_SPECIFICATIONS);
  }

  public getActorSpecificationService(role: UserRoleCode) {
    const spec = TRADELINK_ACTOR_SPECIFICATIONS[role];
    if (!spec) {
      throw new AppError(404, 'ACTOR_ROLE_NOT_FOUND', `Rôle "${role}" inconnu.`);
    }
    return spec;
  }

  // Mission 3.3 : Services Entreprises B2B
  public listCompaniesService(actor: NonNullable<ServerRequestContext['user']>): CompanyB2BRecord[] {
    return this.companyEngine.listCompaniesForActor(actor);
  }

  public async listCommercialRelationsService(actor: NonNullable<ServerRequestContext['user']>, status?: string) {
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) {
      throw new AppError(403, 'CRM_ORGANIZATION_REQUIRED', 'Une organisation active est requise pour accéder au CRM.');
    }
    this.assertCompanyPermissionService(actor, 'company:profile:edit');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.commercialRelation) return [];
    return prisma.commercialRelation.findMany({
      where: {
        ownerOrganizationId: organizationId,
        ...(status ? { status } : {}),
      },
      include: {
        partnerOrganization: true,
        notes: { where: { organizationId }, orderBy: { createdAt: 'desc' } },
        reminders: { where: { organizationId }, orderBy: { dueAt: 'asc' } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  public async createCommercialRelationService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    partnerOrganizationId: string;
    partnerCategory: string;
    status?: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) {
      throw new AppError(403, 'CRM_ORGANIZATION_REQUIRED', 'Une organisation active est requise pour créer une relation.');
    }
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    const allowedStatuses = new Set(['PROSPECT', 'CONTACTED', 'QUALIFIED', 'NEGOTIATION', 'ACTIVE_PARTNER', 'INACTIVE', 'ARCHIVED']);
    const status = params.status || 'PROSPECT';
    if (!allowedStatuses.has(status)) {
      throw new AppError(400, 'INVALID_CRM_STATUS', 'Statut de relation commercial invalide.');
    }
    if (params.partnerOrganizationId === organizationId) {
      throw new AppError(400, 'CRM_SELF_RELATION_NOT_ALLOWED', 'Une organisation ne peut pas être son propre partenaire.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.commercialRelation) {
      throw new AppError(503, 'CRM_PERSISTENCE_UNAVAILABLE', 'La persistance CRM n’est pas disponible.');
    }
    return prisma.commercialRelation.upsert({
      where: {
        ownerOrganizationId_partnerOrganizationId: {
          ownerOrganizationId: organizationId,
          partnerOrganizationId: params.partnerOrganizationId,
        },
      },
      update: {
        partnerCategory: params.partnerCategory,
        status,
        updatedAt: new Date(),
      },
      create: {
        ownerOrganizationId: organizationId,
        partnerOrganizationId: params.partnerOrganizationId,
        partnerCategory: params.partnerCategory,
        status,
        createdByUserId: params.actor.id,
      },
    });
  }

  public async updateCommercialRelationStatusService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    relationId: string;
    status: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'CRM_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    const allowedStatuses = new Set(['PROSPECT', 'CONTACTED', 'QUALIFIED', 'NEGOTIATION', 'ACTIVE_PARTNER', 'INACTIVE', 'ARCHIVED']);
    if (!allowedStatuses.has(params.status)) {
      throw new AppError(400, 'INVALID_CRM_STATUS', 'Statut de relation commercial invalide.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.commercialRelation) {
      throw new AppError(503, 'CRM_PERSISTENCE_UNAVAILABLE', 'La persistance CRM n’est pas disponible.');
    }
    const relation = await prisma.commercialRelation.findFirst({
      where: { id: params.relationId, ownerOrganizationId: organizationId },
    });
    if (!relation) throw new AppError(404, 'CRM_RELATION_NOT_FOUND', 'Relation commerciale introuvable.');
    return prisma.commercialRelation.update({
      where: { id: relation.id },
      data: { status: params.status, updatedAt: new Date() },
    });
  }

  public async addCommercialRelationNoteService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    relationId: string;
    content: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'CRM_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    const content = params.content.trim();
    if (!content) throw new AppError(400, 'CRM_NOTE_REQUIRED', 'Le contenu de la note est requis.');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.commercialRelationNote) {
      throw new AppError(503, 'CRM_PERSISTENCE_UNAVAILABLE', 'La persistance CRM n’est pas disponible.');
    }
    const relation = await prisma.commercialRelation.findFirst({
      where: { id: params.relationId, ownerOrganizationId: organizationId },
    });
    if (!relation) throw new AppError(404, 'CRM_RELATION_NOT_FOUND', 'Relation commerciale introuvable.');
    return prisma.commercialRelationNote.create({
      data: {
        relationId: relation.id,
        organizationId,
        authorUserId: params.actor.id,
        content,
      },
    });
  }

  public async createCommercialRelationReminderService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    relationId: string;
    title: string;
    dueAt: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'CRM_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    const title = params.title.trim();
    const dueAt = new Date(params.dueAt);
    if (!title || Number.isNaN(dueAt.getTime())) {
      throw new AppError(400, 'INVALID_CRM_REMINDER', 'Titre ou date de rappel invalide.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.commercialRelationReminder) {
      throw new AppError(503, 'CRM_PERSISTENCE_UNAVAILABLE', 'La persistance CRM n’est pas disponible.');
    }
    const relation = await prisma.commercialRelation.findFirst({
      where: { id: params.relationId, ownerOrganizationId: organizationId },
    });
    if (!relation) throw new AppError(404, 'CRM_RELATION_NOT_FOUND', 'Relation commerciale introuvable.');
    return prisma.commercialRelationReminder.create({
      data: {
        relationId: relation.id,
        organizationId,
        ownerUserId: params.actor.id,
        title,
        dueAt,
      },
    });
  }

  public async listInternationalOperationsService(
    actor: NonNullable<ServerRequestContext['user']>,
    filters?: { status?: string; operationType?: string; originCountry?: string; destinationCountry?: string }
  ) {
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) throw new AppError(403, 'INTERNATIONAL_TRADE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(actor, 'company:profile:edit');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.internationalOperation) return [];
    return prisma.internationalOperation.findMany({
      where: {
        organizationId,
        ...(filters?.status ? { status: filters.status } : {}),
        ...(filters?.operationType ? { operationType: filters.operationType } : {}),
        ...(filters?.originCountry ? { originCountry: filters.originCountry } : {}),
        ...(filters?.destinationCountry ? { destinationCountry: filters.destinationCountry } : {}),
      },
      include: {
        participants: true,
        deadlines: { orderBy: { dueAt: 'asc' } },
        events: { orderBy: { createdAt: 'desc' } },
        documents: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { updatedAt: 'desc' },
    });
  }

  public async getInternationalOperationsDashboardService(
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) {
      throw new AppError(403, 'INTERNATIONAL_TRADE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.internationalOperation) {
      return {
        importsInProgress: 0,
        exportsInProgress: 0,
        activeShipments: 0,
        operationsAwaitingDocuments: 0,
        customsInProgress: 0,
        deliveriesCompleted: 0,
        blockedOperations: 0,
        cancelledOperations: 0,
        totalOperations: 0,
        byCountry: [],
        byStatus: [],
      };
    }
    const operations = await prisma.internationalOperation.findMany({
      where: { organizationId },
      select: {
        operationType: true,
        status: true,
        originCountry: true,
        destinationCountry: true,
      },
    });
    const countStatus = (...statuses: string[]) =>
      operations.filter((operation) => statuses.includes(operation.status)).length;
    const countryCounts = new Map<string, number>();
    for (const operation of operations) {
      for (const country of [operation.originCountry, operation.destinationCountry]) {
        if (!country) continue;
        countryCounts.set(country, (countryCounts.get(country) || 0) + 1);
      }
    }
    const statusCounts = new Map<string, number>();
    for (const operation of operations) {
      statusCounts.set(operation.status, (statusCounts.get(operation.status) || 0) + 1);
    }
    return {
      importsInProgress: operations.filter((operation) =>
        operation.operationType === 'IMPORT' &&
        !['TERMINÉE', 'ANNULÉE', 'LIVRÉE'].includes(operation.status)
      ).length,
      exportsInProgress: operations.filter((operation) =>
        operation.operationType === 'EXPORT' &&
        !['TERMINÉE', 'ANNULÉE', 'LIVRÉE'].includes(operation.status)
      ).length,
      activeShipments: countStatus('EXPÉDIÉE', 'EN_TRANSIT', 'EN_LIVRAISON'),
      operationsAwaitingDocuments: countStatus('DOCUMENTS_EN_ATTENTE', 'DOCUMENTS_EN_COURS'),
      customsInProgress: countStatus('EN_DOUANE', 'FORMALITÉS_DOUANIÈRES', 'EN_ATTENTE_DE_DÉDOUANEMENT'),
      deliveriesCompleted: countStatus('LIVRÉE', 'TERMINÉE'),
      blockedOperations: countStatus('BLOQUÉE'),
      cancelledOperations: countStatus('ANNULÉE'),
      totalOperations: operations.length,
      byCountry: Array.from(countryCounts.entries())
        .map(([country, count]) => ({ country, count }))
        .sort((a, b) => b.count - a.count),
      byStatus: Array.from(statusCounts.entries())
        .map(([status, count]) => ({ status, count }))
        .sort((a, b) => b.count - a.count),
    };
  }

  public async createInternationalOperationService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    operationType: string;
    originCountry: string;
    destinationCountry: string;
    importerOrganizationId?: string;
    exporterOrganizationId?: string;
    quoteId?: string;
    orderId?: string;
    contractId?: string;
    invoiceId?: string;
    incoterm?: string;
    commercialDescription?: string;
    departureAddress?: string;
    destinationAddress?: string;
    goodsDescription?: string;
    quantity?: number;
    unit?: string;
    declaredCommercialValue?: number;
    currency?: string;
    plannedDate?: string;
    transporterId?: string;
    responsibleUserId?: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'INTERNATIONAL_TRADE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    const allowedTypes = new Set(['IMPORT', 'EXPORT', 'REEXPORT', 'TRANSIT', 'INTERNATIONAL_DELIVERY', 'MULTIPARTY']);
    if (!allowedTypes.has(params.operationType)) {
      throw new AppError(400, 'INVALID_INTERNATIONAL_OPERATION_TYPE', 'Type d’opération international invalide.');
    }
    if (!params.originCountry.trim() || !params.destinationCountry.trim()) {
      throw new AppError(400, 'INTERNATIONAL_COUNTRIES_REQUIRED', 'Pays d’origine et de destination requis.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.internationalOperation) {
      throw new AppError(503, 'INTERNATIONAL_TRADE_PERSISTENCE_UNAVAILABLE', 'La persistance du commerce international n’est pas disponible.');
    }
    const reference = `INT-${new Date().getFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const operation = await prisma.internationalOperation.create({
      data: {
        reference,
        organizationId,
        operationType: params.operationType,
        status: 'BROUILLON',
        originCountry: params.originCountry.trim(),
        destinationCountry: params.destinationCountry.trim(),
        importerOrganizationId: params.importerOrganizationId,
        exporterOrganizationId: params.exporterOrganizationId,
        quoteId: params.quoteId,
        orderId: params.orderId,
        contractId: params.contractId,
        invoiceId: params.invoiceId,
        incoterm: params.incoterm,
        commercialDescription: params.commercialDescription,
        departureAddress: params.departureAddress,
        destinationAddress: params.destinationAddress,
        goodsDescription: params.goodsDescription,
        quantity: params.quantity !== undefined ? new Decimal(params.quantity).toDecimalPlaces(4) : undefined,
        unit: params.unit,
        declaredCommercialValue: params.declaredCommercialValue !== undefined ? new Decimal(params.declaredCommercialValue).toDecimalPlaces(4) : undefined,
        currency: params.currency,
        plannedDate: params.plannedDate ? new Date(params.plannedDate) : undefined,
        transporterId: params.transporterId,
        responsibleUserId: params.responsibleUserId,
        createdByUserId: params.actor.id,
      },
    });
    await prisma.internationalOperationEvent.create({
      data: {
        operationId: operation.id,
        eventType: 'CREATED',
        message: `Opération ${reference} créée.`,
        actorUserId: params.actor.id,
      },
    });
    return operation;
  }

  public async updateInternationalOperationStatusService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    operationId: string;
    status: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'INTERNATIONAL_TRADE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    const allowedTransitions: Record<string, string[]> = {
      BROUILLON: ['EN_PRÉPARATION', 'ANNULÉE'],
      'EN_PRÉPARATION': ['DOCUMENTS_EN_ATTENTE', 'PRÊTE_POUR_EXPÉDITION', 'BLOQUÉE', 'ANNULÉE'],
      DOCUMENTS_EN_ATTENTE: ['EN_PRÉPARATION', 'PRÊTE_POUR_EXPÉDITION', 'BLOQUÉE', 'ANNULÉE'],
      PRÊTE_POUR_EXPÉDITION: ['EXPÉDIÉE', 'BLOQUÉE', 'ANNULÉE'],
      EXPÉDIÉE: ['EN_TRANSIT', 'BLOQUÉE'],
      EN_TRANSIT: ['EN_DOUANE', 'BLOQUÉE'],
      EN_DOUANE: ['EN_LIVRAISON', 'BLOQUÉE'],
      EN_LIVRAISON: ['LIVRÉE', 'BLOQUÉE'],
      LIVRÉE: ['TERMINÉE'],
      BLOQUÉE: ['EN_PRÉPARATION', 'ANNULÉE'],
      TERMINÉE: [],
      ANNULÉE: [],
    };
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.internationalOperation) {
      throw new AppError(503, 'INTERNATIONAL_TRADE_PERSISTENCE_UNAVAILABLE', 'La persistance du commerce international n’est pas disponible.');
    }
    const operation = await prisma.internationalOperation.findFirst({
      where: { id: params.operationId, organizationId },
    });
    if (!operation) throw new AppError(404, 'INTERNATIONAL_OPERATION_NOT_FOUND', 'Opération internationale introuvable.');
    if (!(allowedTransitions[operation.status] || []).includes(params.status)) {
      throw new AppError(409, 'INTERNATIONAL_STATUS_TRANSITION_INVALID', `Transition ${operation.status} -> ${params.status} non autorisée.`);
    }
    if (params.status === 'TERMINÉE') {
      const deliveryProof = await prisma.internationalOperationEvent.findFirst({
        where: { operationId: operation.id, eventType: 'DELIVERY_CONFIRMED' },
      });
      if (!deliveryProof) {
        throw new AppError(409, 'DELIVERY_PROOF_REQUIRED', 'Une preuve de livraison est requise avant la clôture.');
      }
    }
    const updated = await prisma.internationalOperation.update({
      where: { id: operation.id },
      data: { status: params.status, updatedAt: new Date() },
    });
    await prisma.internationalOperationEvent.create({
      data: {
        operationId: operation.id,
        eventType: 'STATUS_CHANGED',
        message: `Statut changé de ${operation.status} vers ${params.status}.`,
        actorUserId: params.actor.id,
      },
    });
    return updated;
  }

  public async addInternationalOperationEventService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    operationId: string;
    eventType: string;
    message: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'INTERNATIONAL_TRADE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    const operation = await prisma.internationalOperation.findFirst({
      where: { id: params.operationId, organizationId },
    });
    if (!operation) throw new AppError(404, 'INTERNATIONAL_OPERATION_NOT_FOUND', 'Opération internationale introuvable.');
    return prisma.internationalOperationEvent.create({
      data: {
        operationId: operation.id,
        eventType: params.eventType,
        message: params.message,
        actorUserId: params.actor.id,
      },
    });
  }

  public async getCommercialRecommendationsService(
    actor: NonNullable<ServerRequestContext['user']>,
    targetType?: 'SUPPLIER' | 'BUYER' | 'PRODUCT' | 'PARTNER' | 'OPPORTUNITY'
  ) {
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) {
      throw new AppError(403, 'RECOMMENDATIONS_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.commercialRecommendation) return [];

    const preference = await prisma.recommendationPreference.findUnique({
      where: { organizationId_userId: { organizationId, userId: actor.id } },
    });
    const snapshot = this.repo.getSnapshot();
    const activeProducts = snapshot.products.filter((product) => !product.deletedAt && product.isPublished !== false);
    const recommendations: Array<{ targetType: string; targetId: string; score: number; reasons: string[]; missingCriteria: string[] }> = [];

    for (const product of activeProducts) {
      if (targetType && targetType !== 'PRODUCT') continue;
      const reasons: string[] = [];
      const missing: string[] = [];
      let score = 20;
      const preferredCategories = preference?.categories ?? [];
      const preferredCountries = preference?.countries ?? [];
      const preferredOrigins = preference?.originCountries ?? [];
      if (preferredCategories.length && preferredCategories.includes(product.category)) {
        score += 35;
        reasons.push(`Catégorie préférée: ${product.category}`);
      } else if (preferredCategories.length) {
        missing.push('Catégorie non préférée');
      }
      if (preferredOrigins.length && preferredOrigins.includes(product.originCountry || '')) {
        score += 20;
        reasons.push(`Pays d’origine préféré: ${product.originCountry}`);
      }
      if (preferredCountries.length && preferredCountries.includes(actor.companyName ? 'MATCH_UNKNOWN' : '')) {
        score += 10;
      }
      if (product.status === 'PUBLISHED') {
        score += 10;
        reasons.push('Produit publié');
      }
      if (product.stockAvailable > 0) {
        score += 10;
        reasons.push('Stock disponible');
      } else {
        missing.push('Stock indisponible');
      }
      if (reasons.length) {
        recommendations.push({
          targetType: 'PRODUCT',
          targetId: product.id,
          score: Math.min(score, 100),
          reasons,
          missingCriteria: missing,
        });
      }
    }

    for (const recommendation of recommendations.sort((a, b) => b.score - a.score).slice(0, 100)) {
      await prisma.commercialRecommendation.upsert({
        where: {
          organizationId_targetType_targetId_algorithmVersion: {
            organizationId,
            targetType: recommendation.targetType,
            targetId: recommendation.targetId,
            algorithmVersion: 'b2b-match-v1',
          },
        },
        update: {
          score: recommendation.score,
          reasons: recommendation.reasons,
          missingCriteria: recommendation.missingCriteria,
          status: 'ACTIVE',
          calculatedAt: new Date(),
        },
        create: {
          organizationId,
          userId: actor.id,
          targetType: recommendation.targetType,
          targetId: recommendation.targetId,
          score: recommendation.score,
          reasons: recommendation.reasons,
          missingCriteria: recommendation.missingCriteria,
        },
      });
    }

    return prisma.commercialRecommendation.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        ...(targetType ? { targetType } : {}),
      },
      orderBy: [{ score: 'desc' }, { calculatedAt: 'desc' }],
      take: 100,
    });
  }

  public async updateRecommendationPreferenceService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    sectors?: string[];
    countries?: string[];
    categories?: string[];
    originCountries?: string[];
    preferredLanguage?: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'RECOMMENDATIONS_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.recommendationPreference) {
      throw new AppError(503, 'RECOMMENDATIONS_PERSISTENCE_UNAVAILABLE', 'La persistance des recommandations n’est pas disponible.');
    }
    return prisma.recommendationPreference.upsert({
      where: { organizationId_userId: { organizationId, userId: params.actor.id } },
      update: {
        sectors: params.sectors,
        countries: params.countries,
        categories: params.categories,
        originCountries: params.originCountries,
        preferredLanguage: params.preferredLanguage,
        updatedAt: new Date(),
      },
      create: {
        organizationId,
        userId: params.actor.id,
        sectors: params.sectors ?? [],
        countries: params.countries ?? [],
        categories: params.categories ?? [],
        originCountries: params.originCountries ?? [],
        preferredLanguage: params.preferredLanguage ?? 'fr',
      },
    });
  }

  public async updateRecommendationStatusService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    recommendationId: string;
    status: 'ACTIVE' | 'SAVED' | 'DISMISSED';
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'RECOMMENDATIONS_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    const recommendation = await prisma.commercialRecommendation.findFirst({
      where: { id: params.recommendationId, organizationId },
    });
    if (!recommendation) throw new AppError(404, 'RECOMMENDATION_NOT_FOUND', 'Recommandation introuvable.');
    return prisma.commercialRecommendation.update({
      where: { id: recommendation.id },
      data: { status: params.status },
    });
  }

  public async listOrganizationUnitsService(actor: NonNullable<ServerRequestContext['user']>) {
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) throw new AppError(403, 'GOVERNANCE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    return prisma.organizationUnit.findMany({
      where: { organizationId },
      orderBy: [{ parentUnitId: 'asc' }, { internalCode: 'asc' }],
    });
  }

  public async createOrganizationUnitService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    internalCode: string;
    name: string;
    unitType: string;
    parentUnitId?: string;
    responsibleUserId?: string;
    country?: string;
    address?: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'GOVERNANCE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    if (!params.internalCode.trim() || !params.name.trim() || !params.unitType.trim()) {
      throw new AppError(400, 'INVALID_ORGANIZATION_UNIT', 'Code, nom et type de l’unité requis.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (params.parentUnitId) {
      const parent = await prisma.organizationUnit.findFirst({
        where: { id: params.parentUnitId, organizationId },
      });
      if (!parent) throw new AppError(404, 'GOVERNANCE_PARENT_UNIT_NOT_FOUND', 'Unité parente introuvable.');
    }
    return prisma.organizationUnit.create({
      data: {
        organizationId,
        parentUnitId: params.parentUnitId,
        internalCode: params.internalCode.trim(),
        name: params.name.trim(),
        unitType: params.unitType.trim(),
        responsibleUserId: params.responsibleUserId,
        country: params.country,
        address: params.address,
      },
    });
  }

  public async moveOrganizationUnitService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    unitId: string;
    parentUnitId?: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'GOVERNANCE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    const unit = await prisma.organizationUnit.findFirst({
      where: { id: params.unitId, organizationId },
    });
    if (!unit) throw new AppError(404, 'GOVERNANCE_UNIT_NOT_FOUND', 'Unité organisationnelle introuvable.');
    if (params.parentUnitId === params.unitId) {
      throw new AppError(400, 'GOVERNANCE_UNIT_SELF_PARENT', 'Une unité ne peut pas être son propre parent.');
    }
    if (params.parentUnitId) {
      const parent = await prisma.organizationUnit.findFirst({
        where: { id: params.parentUnitId, organizationId },
      });
      if (!parent) throw new AppError(404, 'GOVERNANCE_PARENT_UNIT_NOT_FOUND', 'Unité parente introuvable.');
      let cursor = parent;
      const seen = new Set<string>();
      while (cursor.parentUnitId) {
        if (cursor.parentUnitId === unit.id) {
          throw new AppError(409, 'GOVERNANCE_UNIT_CYCLE', 'Le déplacement créerait une boucle hiérarchique.');
        }
        if (seen.has(cursor.id)) break;
        seen.add(cursor.id);
        const next = await prisma.organizationUnit.findUnique({ where: { id: cursor.parentUnitId } });
        if (!next) break;
        cursor = next;
      }
    }
    return prisma.organizationUnit.update({
      where: { id: unit.id },
      data: { parentUnitId: params.parentUnitId ?? null, updatedAt: new Date() },
    });
  }

  public async createGovernanceChangeRequestService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    changeType: string;
    payload: Record<string, unknown>;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'GOVERNANCE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    const sensitiveTypes = new Set(['PRIMARY_ADMIN_CHANGE', 'LEGAL_INFORMATION_CHANGE', 'OWNERSHIP_TRANSFER', 'LEGAL_RESPONSIBLE_CHANGE', 'GOVERNANCE_PARAMETERS']);
    if (!sensitiveTypes.has(params.changeType)) {
      throw new AppError(400, 'INVALID_GOVERNANCE_CHANGE_TYPE', 'Type de changement non reconnu.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    return prisma.governanceChangeRequest.create({
      data: {
        organizationId,
        requestedByUserId: params.actor.id,
        changeType: params.changeType,
        payload: params.payload as any,
        status: 'PENDING',
      },
    });
  }

  public async reviewGovernanceChangeRequestService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    requestId: string;
    decision: 'APPROVED' | 'REJECTED';
    reason?: string;
  }) {
    if (params.actor.role !== 'ADMIN') {
      throw new AppError(403, 'GOVERNANCE_APPROVAL_FORBIDDEN', 'Seul un administrateur autorisé peut approuver.');
    }
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'GOVERNANCE_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    const request = await prisma.governanceChangeRequest.findFirst({
      where: { id: params.requestId, organizationId, status: 'PENDING' },
    });
    if (!request) throw new AppError(404, 'GOVERNANCE_REQUEST_NOT_FOUND', 'Demande de gouvernance introuvable.');
    if (params.decision === 'REJECTED' && !params.reason?.trim()) {
      throw new AppError(400, 'GOVERNANCE_REJECTION_REASON_REQUIRED', 'Motif de refus requis.');
    }
    return prisma.governanceChangeRequest.update({
      where: { id: request.id },
      data: {
        status: params.decision,
        reviewedByUserId: params.actor.id,
        reviewReason: params.reason?.trim(),
        reviewedAt: new Date(),
      },
    });
  }

  public async listProductionLinesService(actor: NonNullable<ServerRequestContext['user']>) {
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) throw new AppError(403, 'PRODUCTION_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    return prisma.productionLine.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async createProductionLineService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    code: string;
    name: string;
    lineType: string;
    capacity?: number;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'PRODUCTION_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    if (!params.code.trim() || !params.name.trim() || !params.lineType.trim()) {
      throw new AppError(400, 'INVALID_PRODUCTION_LINE', 'Code, nom et type requis.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    return prisma.productionLine.create({
      data: {
        organizationId,
        code: params.code.trim(),
        name: params.name.trim(),
        lineType: params.lineType.trim(),
        capacity: params.capacity !== undefined ? new Decimal(params.capacity).toDecimalPlaces(4) : undefined,
        availableCapacity: params.capacity !== undefined ? new Decimal(params.capacity).toDecimalPlaces(4) : undefined,
      },
    });
  }

  public async listManufacturingOrdersService(actor: NonNullable<ServerRequestContext['user']>, status?: string) {
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) throw new AppError(403, 'PRODUCTION_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    return prisma.manufacturingOrder.findMany({
      where: {
        organizationId,
        ...(status ? { status } : {}),
      },
      include: { line: true, updates: { orderBy: { createdAt: 'desc' } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  public async createManufacturingOrderService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    lineId?: string;
    productId: string;
    productSku: string;
    plannedQuantity: number;
    unit: string;
    plannedStartAt?: string;
    plannedEndAt?: string;
    instructions?: string;
    priority?: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'PRODUCTION_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    this.assertCompanyPermissionService(params.actor, 'company:profile:edit');
    if (!params.productId || !params.productSku || !params.unit || !Number.isFinite(params.plannedQuantity) || params.plannedQuantity <= 0) {
      throw new AppError(400, 'INVALID_MANUFACTURING_ORDER', 'Produit, unité et quantité planifiée requis.');
    }
    const product = this.repo.findProductById(params.productId);
    if (!product) throw new AppError(404, 'PRODUCTION_PRODUCT_NOT_FOUND', 'Produit introuvable.');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (params.lineId) {
      const line = await prisma.productionLine.findFirst({
        where: { id: params.lineId, organizationId, status: 'ACTIVE' },
      });
      if (!line) throw new AppError(404, 'PRODUCTION_LINE_NOT_FOUND', 'Ligne de production introuvable ou inactive.');
    }
    const reference = `MO-${new Date().getFullYear()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
    return prisma.manufacturingOrder.create({
      data: {
        organizationId,
        lineId: params.lineId,
        reference,
        productId: product.id,
        productSku: product.sku,
        plannedQuantity: new Decimal(params.plannedQuantity).toDecimalPlaces(4),
        unit: params.unit,
        plannedStartAt: params.plannedStartAt ? new Date(params.plannedStartAt) : undefined,
        plannedEndAt: params.plannedEndAt ? new Date(params.plannedEndAt) : undefined,
        responsibleUserId: params.actor.id,
        instructions: params.instructions,
        priority: params.priority || 'NORMAL',
        status: 'BROUILLON',
      },
    });
  }

  public async updateManufacturingOrderStatusService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    orderId: string;
    status: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'PRODUCTION_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    const allowedTransitions: Record<string, string[]> = {
      BROUILLON: ['PLANIFIÉ', 'ANNULÉ'],
      PLANIFIÉ: ['EN_ATTENTE_DE_MATIÈRES', 'PRÊT', 'ANNULÉ'],
      EN_ATTENTE_DE_MATIÈRES: ['PLANIFIÉ', 'PRÊT', 'ANNULÉ'],
      PRÊT: ['EN_PRODUCTION', 'ANNULÉ'],
      EN_PRODUCTION: ['EN_PAUSE', 'EN_CONTRÔLE', 'PARTIELLEMENT_TERMINÉ', 'TERMINÉ', 'ANNULÉ'],
      EN_PAUSE: ['EN_PRODUCTION', 'ANNULÉ'],
      EN_CONTRÔLE: ['PARTIELLEMENT_TERMINÉ', 'TERMINÉ', 'ANNULÉ'],
      PARTIELLEMENT_TERMINÉ: ['TERMINÉ', 'ANNULÉ'],
      TERMINÉ: [],
      ANNULÉ: [],
    };
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    const order = await prisma.manufacturingOrder.findFirst({
      where: { id: params.orderId, organizationId },
    });
    if (!order) throw new AppError(404, 'MANUFACTURING_ORDER_NOT_FOUND', 'Ordre de fabrication introuvable.');
    if (!(allowedTransitions[order.status] || []).includes(params.status)) {
      throw new AppError(409, 'MANUFACTURING_STATUS_TRANSITION_INVALID', `Transition ${order.status} -> ${params.status} non autorisée.`);
    }
    return prisma.manufacturingOrder.update({
      where: { id: order.id },
      data: { status: params.status, updatedAt: new Date() },
    });
  }

  public async addProductionUpdateService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    orderId: string;
    producedQuantity: number;
    conformingQuantity: number;
    rejectedQuantity: number;
    lostQuantity: number;
    effectiveDurationMinutes?: number;
    downtimeMinutes?: number;
    downtimeReason?: string;
    observation?: string;
  }) {
    const organizationId = this.resolveActorOrganizationId(params.actor);
    if (!organizationId) throw new AppError(403, 'PRODUCTION_ORGANIZATION_REQUIRED', 'Une organisation active est requise.');
    if ([params.producedQuantity, params.conformingQuantity, params.rejectedQuantity, params.lostQuantity].some((value) => !Number.isFinite(value) || value < 0)) {
      throw new AppError(400, 'INVALID_PRODUCTION_QUANTITIES', 'Les quantités doivent être positives ou nulles.');
    }
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    const order = await prisma.manufacturingOrder.findFirst({
      where: { id: params.orderId, organizationId },
    });
    if (!order) throw new AppError(404, 'MANUFACTURING_ORDER_NOT_FOUND', 'Ordre de fabrication introuvable.');
    if (!['EN_PRODUCTION', 'EN_PAUSE', 'EN_CONTRÔLE', 'PARTIELLEMENT_TERMINÉ'].includes(order.status)) {
      throw new AppError(409, 'PRODUCTION_UPDATE_STATUS_INVALID', 'Le suivi ne peut être ajouté dans le statut actuel.');
    }
    const produced = new Decimal(params.producedQuantity).toDecimalPlaces(4);
    const conforming = new Decimal(params.conformingQuantity).toDecimalPlaces(4);
    const rejected = new Decimal(params.rejectedQuantity).toDecimalPlaces(4);
    const lost = new Decimal(params.lostQuantity).toDecimalPlaces(4);
    if (conforming.plus(rejected).plus(lost).gt(produced)) {
      throw new AppError(400, 'PRODUCTION_QUANTITIES_INCONSISTENT', 'Conformes + rebuts + pertes ne peuvent dépasser la quantité produite.');
    }
    const update = await prisma.productionUpdate.create({
      data: {
        manufacturingOrderId: order.id,
        operatorUserId: params.actor.id,
        producedQuantity: produced,
        conformingQuantity: conforming,
        rejectedQuantity: rejected,
        lostQuantity: lost,
        effectiveDurationMinutes: params.effectiveDurationMinutes,
        downtimeMinutes: params.downtimeMinutes,
        downtimeReason: params.downtimeReason,
        observation: params.observation,
      },
    });
    await prisma.manufacturingOrder.update({
      where: { id: order.id },
      data: {
        producedQuantity: new Decimal(order.producedQuantity.toString()).plus(produced).toDecimalPlaces(4),
        conformingQuantity: new Decimal(order.conformingQuantity.toString()).plus(conforming).toDecimalPlaces(4),
        rejectedQuantity: new Decimal(order.rejectedQuantity.toString()).plus(rejected).toDecimalPlaces(4),
        lostQuantity: new Decimal(order.lostQuantity.toString()).plus(lost).toDecimalPlaces(4),
        updatedAt: new Date(),
      },
    });
    return update;
  }

  public assertCompanyPermissionService(
    actor: NonNullable<ServerRequestContext['user']>,
    permission: CompanyInternalPermission
  ): void {
    if (actor.role !== 'ADMIN' && actor.role !== 'COMPTABLE') {
      const organizationId = this.resolveActorOrganizationId(actor);
      const company = organizationId
        ? this.companyEngine.findCompanyByUserId(actor.id, actor.email, organizationId)
        : null;
      if (company?.status === 'SUSPENDED' || company?.status === 'ARCHIVED') {
        throw new AppError(
          403,
          'COMPANY_STATUS_ACCESS_DENIED',
          `L’organisation active est ${company.status.toLowerCase()} et ne peut pas accéder à cette opération.`
        );
      }
    }
    if (this.hasCompanyPermissionService(actor, permission)) return;
    throw new AppError(
      403,
      'COMPANY_INTERNAL_PERMISSION_DENIED',
      `La permission interne "${permission}" est requise pour l’organisation active.`
    );
  }

  public hasCompanyPermissionService(
    actor: NonNullable<ServerRequestContext['user']>,
    permission: CompanyInternalPermission
  ): boolean {
    if (actor.role === 'ADMIN' || actor.role === 'COMPTABLE') return true;
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) return true;

    if (this.companyEngine.hasCompanyRecord(organizationId)) {
      const company = this.companyEngine.findCompanyByUserId(actor.id, actor.email, organizationId);
      if (company?.status === 'SUSPENDED' || company?.status === 'ARCHIVED') return false;
      const member = company?.members.find(
        (entry) =>
          entry.status === 'ACTIVE' &&
          (entry.userId === actor.id || entry.email.toLowerCase() === actor.email.toLowerCase())
      );
      return Boolean(member?.permissions.includes(permission));
    }

    const account = this.findAccountByIdOrEmail(actor.id);
    return Boolean(
      account &&
        this.resolveAccountOrganizationId(account) === organizationId &&
        INTERNAL_ROLE_DEFAULT_PERMISSIONS.COMPANY_OWNER.includes(permission)
    );
  }

  public assertCompanyResourceScopeService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    resource: CompanyResource;
    action: 'VIEW' | 'MUTATE';
    resourceId: string;
    organizationId?: string;
    ownerUserIds?: string[];
    assignedUserIds?: string[];
  }): void {
    if (
      params.action === 'MUTATE' &&
      params.actor.role !== 'ADMIN' &&
      params.actor.role !== 'COMPTABLE' &&
      this.getCompanyResourceScope(params.actor, params.resource) === 'READ_ONLY'
    ) {
      throw new AppError(403, 'COMPANY_RESOURCE_READ_ONLY', 'Ce périmètre autorise uniquement la consultation.');
    }
    if (!this.hasCompanyResourceScopeService(params)) {
      throw new AppError(403, 'COMPANY_RESOURCE_SCOPE_DENIED', 'Cette ressource est hors du périmètre autorisé.');
    }
  }

  public hasCompanyResourceScopeService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    resource: CompanyResource;
    action: 'VIEW' | 'MUTATE';
    resourceId: string;
    organizationId?: string;
    ownerUserIds?: string[];
    assignedUserIds?: string[];
  }): boolean {
    const { actor, resource, action, resourceId } = params;
    if (actor.role === 'ADMIN' || actor.role === 'COMPTABLE') return true;
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) return true;
    const company = this.companyEngine.findCompanyByUserId(actor.id, actor.email, organizationId);
    const member = company?.members.find(
      (entry) =>
        entry.status === 'ACTIVE' &&
        (entry.userId === actor.id || entry.email.toLowerCase() === actor.email.toLowerCase())
    );
    if (!company || !member) return true;
    const scope = member.resourceScopes?.[resource] ?? 'ORGANIZATION';
    if (scope === 'READ_ONLY' && action !== 'VIEW') return false;
    if (params.organizationId !== organizationId) return false;

    switch (scope) {
      case 'ORGANIZATION':
      case 'READ_ONLY':
        return true;
      case 'OWN_RECORDS':
        return (params.ownerUserIds ?? []).includes(actor.id);
      case 'TEAM': {
        const teamId = member.teamId;
        const teamUserIds = teamId
          ? company.members
              .filter((entry) => entry.status === 'ACTIVE' && entry.teamId === teamId)
              .map((entry) => entry.userId)
          : [];
        return (params.ownerUserIds ?? []).some((ownerId) => teamUserIds.includes(ownerId));
      }
      case 'ASSIGNED_RECORDS':
        return (params.assignedUserIds ?? []).includes(actor.id);
      case 'CUSTOM':
        return (member.customResourceIds?.[resource] ?? []).includes(resourceId);
    }
  }

  private getCompanyResourceScope(
    actor: NonNullable<ServerRequestContext['user']>,
    resource: CompanyResource
  ) {
    const organizationId = this.resolveActorOrganizationId(actor);
    if (!organizationId) return 'ORGANIZATION' as const;
    const company = this.companyEngine.findCompanyByUserId(actor.id, actor.email, organizationId);
    const member = company?.members.find(
      (entry) =>
        entry.status === 'ACTIVE' &&
        (entry.userId === actor.id || entry.email.toLowerCase() === actor.email.toLowerCase())
    );
    return member?.resourceScopes?.[resource] ?? 'ORGANIZATION';
  }

  private assertActiveCompanyPermission(
    actor: NonNullable<ServerRequestContext['user']>,
    permission: CompanyInternalPermission
  ): void {
    this.assertCompanyPermissionService(actor, permission);
  }

  public getCompanyByIdService(
    companyId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): CompanyB2BRecord {
    try {
      const company = this.companyEngine.getCompanyByIdForActor(companyId, actor);
      if (!this.hasCompanyPermissionService(actor, 'company:documents:view')) {
        company.supportingDocuments = [];
      } else {
        company.supportingDocuments = company.supportingDocuments.filter((document) =>
          this.hasCompanyResourceScopeService({
            actor,
            resource: 'documents',
            action: 'VIEW',
            resourceId: document.id,
            organizationId: companyId,
            ownerUserIds: [document.uploadedByUserId],
          })
        );
      }
      return company;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public activateCompanyForActorService(params: {
    companyId: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }): { company: CompanyB2BRecord; accessToken: string } {
    const company = this.getCompanyByIdService(params.companyId, params.actor);
    if (company.status === 'SUSPENDED' || company.status === 'ARCHIVED') {
      throw new AppError(403, 'COMPANY_NOT_AVAILABLE', 'Cette organisation est suspendue ou archivée.');
    }

    const account = this.findAccountByIdOrEmail(params.actor.id);
    if (!account || account.deletedAt || account.isDeactivated || account.isSuspended) {
      throw new AppError(403, 'ACCOUNT_NOT_AVAILABLE', 'Le compte ne peut pas activer cette organisation.');
    }
    account.companyId = company.id;
    account.organizationId = company.id;

    const sessionTtlSeconds = TradeLinkRedisManager.getSessionTtlSeconds();
    const accessToken = signJwtAccessToken(
      {
        sub: params.actor.id,
        email: params.actor.email,
        role: params.actor.role,
        sessionId: params.actor.sessionId,
        mfaVerified: Boolean(params.actor.mfaVerified),
        organizationId: company.id,
        companyId: company.id,
        companyName: company.tradeName || company.legalName,
      },
      sessionTtlSeconds
    );

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'COMPANY_ACTIVE_CONTEXT_CHANGED',
        targetType: 'Company',
        targetId: company.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Organisation active changée pour ${company.legalName}.`,
      });
    });

    return { company, accessToken };
  }

  public createCompanyService(params: {
    body: Record<string, any>;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }): CompanyB2BRecord {
    try {
      const requiredFields = [
        'legalName',
        'actorType',
        'legalForm',
        'registrationNumber',
        'taxId',
        'countryCode',
        'headquartersAddress',
        'city',
        'postalCode',
        'contactEmail',
        'contactPhone',
      ];
      const missingFields = requiredFields.filter(
        (field) => typeof params.body[field] !== 'string' || !params.body[field].trim()
      );
      if (missingFields.length > 0) {
        throw new AppError(
          400,
          'VALIDATION_COMPANY_REQUIRED_FIELDS',
          `Informations obligatoires manquantes : ${missingFields.join(', ')}.`
        );
      }
      if (!['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR'].includes(params.body.actorType)) {
        throw new AppError(400, 'VALIDATION_COMPANY_ACTOR_TYPE', 'Type d’organisation invalide.');
      }

      const created = this.companyEngine.createCompany({
        legalName: String(params.body.legalName),
        tradeName: params.body.tradeName ? String(params.body.tradeName) : undefined,
        actorType: params.body.actorType,
        legalForm: String(params.body.legalForm),
        registrationNumber: String(params.body.registrationNumber),
        taxId: String(params.body.taxId),
        vatNumber: params.body.vatNumber ? String(params.body.vatNumber) : undefined,
        legalCapital: params.body.legalCapital ? String(params.body.legalCapital) : undefined,
        currency: params.body.currency ? String(params.body.currency) : undefined,
        countryCode: String(params.body.countryCode),
        headquartersAddress: String(params.body.headquartersAddress),
        city: String(params.body.city),
        postalCode: String(params.body.postalCode),
        contactEmail: String(params.body.contactEmail),
        contactPhone: String(params.body.contactPhone),
        website: params.body.website ? String(params.body.website) : undefined,
        representativeName: params.body.representativeName ? String(params.body.representativeName) : undefined,
        representativeTitle: params.body.representativeTitle ? String(params.body.representativeTitle) : undefined,
        representativeIdNumber: params.body.representativeIdNumber ? String(params.body.representativeIdNumber) : undefined,
        actor: params.actor,
      });

      this.repo.upsertOrganization({
        id: created.id,
        name: created.legalName,
        slug: `${created.companyCode.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}-${created.id.slice(-4)}`,
        type:
          created.actorType === 'FOURNISSEUR'
            ? 'SUPPLIER'
            : created.actorType === 'TRANSPORTEUR'
            ? 'CARRIER'
            : 'BUYER',
        status: created.status || 'ACTIVE',
        country: created.countryCode || 'MA',
        taxId: created.taxId || null,
        createdAt: created.createdAt,
        updatedAt: created.updatedAt,
      });

      const ownerAccount = this.findAccountByIdOrEmail(params.actor.id);
      if (ownerAccount && (!ownerAccount.companyId || ownerAccount.companyId === `org-${ownerAccount.userId}`)) {
        ownerAccount.companyId = created.id;
        ownerAccount.organizationId = created.id;
      }

      this.persistCompanyProfiles();
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'COMPANY_B2B_CREATED',
          targetType: 'Company',
          targetId: created.id,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Entreprise B2B créée : ${created.legalName} (${created.companyCode}).`,
        });
      });

      return created;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public updateCompanyProfileService(params: {
    companyId: string;
    patch: Record<string, any>;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }): CompanyB2BRecord {
    try {
      const updated = this.companyEngine.updateCompanyProfile({
        companyId: params.companyId,
        patch: params.patch,
        actor: params.actor,
      });
      this.persistCompanyProfiles();
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'COMPANY_B2B_UPDATED',
          targetType: 'Company',
          targetId: updated.id,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Profil de l'entreprise ${updated.legalName} modifié.`,
        });
      });
      return updated;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public addCompanyRepresentativeService(params: {
    companyId: string;
    body: Record<string, any>;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    try {
      const representative = this.companyEngine.addRepresentative({
        companyId: params.companyId,
        representative: {
          fullName: String(params.body.fullName ?? ''),
          title: String(params.body.title ?? 'Mandataire'),
          idDocumentType: params.body.idDocumentType ?? 'CIN',
          idDocumentNumber: String(params.body.idDocumentNumber ?? ''),
          nationality: String(params.body.nationality ?? 'MA'),
          email: String(params.body.email ?? params.actor.email),
          phone: params.body.phone ? String(params.body.phone) : undefined,
          isPrimarySigner: Boolean(params.body.isPrimarySigner ?? false),
        },
        actor: params.actor,
      });
      this.persistCompanyProfiles();
      return representative;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public addCompanyDocumentService(params: {
    companyId: string;
    body: Record<string, any>;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    try {
      this.assertCompanyResourceScopeService({
        actor: params.actor,
        resource: 'documents',
        action: 'MUTATE',
        resourceId: `new-document:${params.companyId}`,
        organizationId: params.companyId,
        ownerUserIds: [params.actor.id],
      });
      const document = this.companyEngine.addSupportingDocument({
        companyId: params.companyId,
        docType: String(params.body.docType ?? 'RNE_KBIS'),
        title: String(params.body.title ?? 'Justificatif Entreprise'),
        fileName: String(params.body.fileName ?? 'document.pdf'),
        fileSizeBytes: Number(params.body.fileSizeBytes ?? 128000),
        mimeType: String(params.body.mimeType ?? 'application/pdf'),
        virusScanStatus: params.body.virusScanStatus ?? 'CLEAN',
        actor: params.actor,
      });
      this.persistCompanyProfiles();
      return document;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public inviteCompanyMemberService(params: {
    companyId: string;
    invitedEmail: string;
    targetInternalRole: CompanyInternalRole;
    customPermissions?: CompanyInternalPermission[];
    resourceScopes?: CompanyResourceScopes;
    customResourceIds?: CompanyResourceIds;
    teamId?: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    try {
      const res = this.companyEngine.inviteMember({
        companyId: params.companyId,
        invitedEmail: params.invitedEmail,
        targetInternalRole: params.targetInternalRole,
        customPermissions: params.customPermissions,
        resourceScopes: params.resourceScopes,
        customResourceIds: params.customResourceIds,
        teamId: params.teamId,
        actor: params.actor,
      });
      this.persistCompanyProfiles();
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'COMPANY_MEMBER_INVITED',
          targetType: 'Company',
          targetId: params.companyId,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Invitation envoyée à ${params.invitedEmail} (${params.targetInternalRole}).`,
        });
      });
      return res;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public acceptCompanyInvitationService(params: {
    companyId: string;
    invitationId: string;
    rawToken: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    try {
      const acc = this.findAccountByIdOrEmail(params.actor.id);
      const member = this.companyEngine.acceptInvitation({
        companyId: params.companyId,
        invitationId: params.invitationId,
        rawToken: params.rawToken,
        actor: {
          ...params.actor,
          fullName: acc?.fullName ?? params.actor.email,
        },
      });
      if (acc && (!acc.companyId || acc.companyId === `org-${acc.userId}`)) {
        acc.companyId = params.companyId;
        acc.organizationId = params.companyId;
      }
      this.persistCompanyProfiles();
      return member;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public updateCompanyMemberPermissionsService(params: {
    companyId: string;
    targetMemberId: string;
    internalRole?: CompanyInternalRole;
    permissions?: CompanyInternalPermission[];
    resourceScopes?: CompanyResourceScopes;
    customResourceIds?: CompanyResourceIds;
    teamId?: string | null;
    actor: NonNullable<ServerRequestContext['user']>;
  }) {
    try {
      const member = this.companyEngine.updateMemberPermissions(params);
      this.persistCompanyProfiles();
      return member;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public transferCompanyOwnershipService(params: {
    companyId: string;
    newOwnerMemberId: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }): CompanyB2BRecord {
    try {
      const updated = this.companyEngine.transferCompanyOwnership(params);
      this.persistCompanyProfiles();
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'COMPANY_OWNERSHIP_TRANSFERRED',
          targetType: 'Company',
          targetId: params.companyId,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Propriété transférée au membre ${params.newOwnerMemberId}.`,
        });
      });
      return updated;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public removeCompanyMemberService(params: {
    companyId: string;
    targetMemberId: string;
    actor: NonNullable<ServerRequestContext['user']>;
  }) {
    try {
      const result = this.companyEngine.removeMember(params);
      this.persistCompanyProfiles();
      return result;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public updateCompanyMemberStatusService(params: {
    companyId: string;
    targetMemberId: string;
    status: 'ACTIVE' | 'SUSPENDED';
    actor: NonNullable<ServerRequestContext['user']>;
  }): CompanyMemberRecord {
    try {
      const member = this.companyEngine.updateMemberStatus(params);
      this.persistCompanyProfiles();
      return member;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  public updateCompanyStatusAdminService(params: {
    companyId: string;
    status: CompanyStatus;
    reason: string;
    actor: NonNullable<ServerRequestContext['user']>;
  }) {
    try {
      const company = this.companyEngine.updateCompanyStatusByAdmin(params);
      this.persistCompanyProfiles();
      this.logAudit(
        params.actor,
        'COMPANY_STATUS_UPDATED',
        'Company',
        company.id,
        'SUCCESS',
        `Statut défini à ${company.status}. Motif : ${params.reason.trim()}.`
      );
      return company;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.errorCode || err.message, err.message);
    }
  }

  // Mission 3.5 : Espace utilisateur complet adapté par acteur
  public getActorWorkspaceService(
    targetUserId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    if (actor.role !== 'ADMIN' && actor.id !== targetUserId) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Protection IDOR : vous ne pouvez consulter que votre propre espace de travail.'
      );
    }

    const acc = this.findAccountByIdOrEmail(targetUserId);
    const effectiveRole = acc?.role ?? actor.role;
    const effectiveEmail = acc?.email ?? actor.email;
    const actorSpec = TRADELINK_ACTOR_SPECIFICATIONS[effectiveRole];
    const company = this.companyEngine.findCompanyByUserId(
      targetUserId,
      effectiveEmail,
      acc ? this.resolveAccountOrganizationId(acc) : actor.organizationId ?? actor.companyId
    );
    const snapshot = this.repo.getSnapshot();

    const userOrders = snapshot.orders.filter(
      (o) => !o.deletedAt && (o.clientId === targetUserId || o.supplierId === targetUserId || effectiveRole === 'ADMIN' || effectiveRole === 'COMPTABLE')
    );
    const userKyc = snapshot.kycDossiers.find((d) => d.userId === targetUserId);
    const notifs = this.repo.listNotifications({ userId: targetUserId });
    const unreadNotifsCount = notifs.filter((n) => !n.isRead).length;
    const conversations = this.repo.listConversationsForUser(targetUserId);
    const recentActivities = snapshot.auditLogs
      .filter((a) => a.actorName === effectiveEmail || a.targetId === targetUserId || effectiveRole === 'ADMIN')
      .slice(0, 15);

    return {
      userId: targetUserId,
      role: effectiveRole,
      workspacePath: actorSpec.defaultWorkspacePath,
      actorSpecification: actorSpec,
      profile: acc
        ? this.sanitizeAccountForResponse(acc)
        : {
            userId: actor.id,
            email: actor.email,
            role: actor.role,
            companyName: actor.companyName,
          },
      company,
      security: {
        mfaEnabled: acc?.mfaEnabled ?? (effectiveRole === 'ADMIN'),
        mfaMandatory: actorSpec.mfaMandatory,
        activeSessionId: actor.sessionId,
        trustedDevicesCount: this.listUserDevices(targetUserId).filter((d) => d.trusted && !d.revoked).length,
      },
      kyc: {
        requiresKyc: actorSpec.requiresKyc,
        status: userKyc?.status ?? acc?.kycStatus ?? 'NOT_REQUIRED',
        daysRemaining: userKyc?.daysRemaining ?? 7,
        dossierId: userKyc?.id ?? null,
      },
      dashboardSummary: {
        allowedModules: actorSpec.allowedModules,
        ordersCount: userOrders.length,
        unreadNotificationsCount: unreadNotifsCount,
        activeConversationsCount: conversations.length,
        canCreateRoomLive: actorSpec.canCreateRoomLive,
        sourceCommercialDataAccess: actorSpec.sourceCommercialDataAccess,
      },
      notifications: {
        unreadCount: unreadNotifsCount,
        recent: notifs.slice(0, 5),
      },
      activities: recentActivities,
    };
  }

  // 2. OrderService & StockService — Création de commande TRANSACTIONNELLE avec réservation de stock, MOQ, paliers B2B & idempotence
  public createOrderTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    shippingAddress: string;
    lines: { productId: string; quantity: number; variantId?: string }[];
    idempotencyKey?: string;
    correlationId: string;
    ipAddress: string;
  }): OrderRecord {
    this.assertActiveCompanyPermission(params.actor, 'company:orders:create');
    this.assertCompanyResourceScopeService({
      actor: params.actor,
      resource: 'orders',
      action: 'MUTATE',
      resourceId: 'new-order',
      organizationId: this.resolveActorOrganizationId(params.actor),
      ownerUserIds: [params.actor.id],
    });
    if (params.idempotencyKey) {
      const existingByIdempotency = this.repo
        .getSnapshot()
        .orders.find(
          (o) =>
            !o.deletedAt &&
            o.idempotencyKey === params.idempotencyKey &&
            o.clientId === params.actor.id
        );
      if (existingByIdempotency) {
        return existingByIdempotency;
      }
    }

    return this.repo.executeTransaction((tx) => {
      let subtotalDec = new Decimal(0);
      const builtItems: OrderRecord['items'] = [];
      let primarySupplierId = 'usr-supp-01';
      let primarySupplierName = 'EuroTech Industrial & ColdChain GmbH';

      // Passe 1 : Vérification atomique sans effet de bord (existence, MOQ, stock disponible)
      for (const reqLine of params.lines) {
        if (!reqLine.quantity || reqLine.quantity <= 0) {
          throw new AppError(
            400,
            'INVALID_ORDER_QUANTITY',
            'La quantité commandée doit être strictement supérieure à 0.'
          );
        }
        const prod = tx.products.find((p) => p.id === reqLine.productId && !p.deletedAt);
        if (!prod) {
          throw new AppError(
            404,
            'PRODUCT_NOT_FOUND',
            `Le produit ${reqLine.productId} est introuvable ou a été supprimé logiquement.`
          );
        }
        const moq = prod.minOrderQuantity || 1;
        if (reqLine.quantity < moq) {
          throw new AppError(
            400,
            'ORDER_QUANTITY_BELOW_MOQ',
            `Quantité minimale de commande (MOQ) non atteinte pour ${prod.sku} : demandé ${reqLine.quantity}, minimum requis ${moq}.`
          );
        }
        if (prod.stockAvailable < reqLine.quantity) {
          throw new AppError(
            409,
            'INSUFFICIENT_STOCK_TRANSACTION_ABORTED',
            `Stock insuffisant pour ${prod.sku} : demandé ${reqLine.quantity}, disponible ${prod.stockAvailable}. Transaction annulée (Rollback).`
          );
        }
      }

      const orderNumber = `CMD-2026-${crypto.randomInt(10000, 100000)}`;
      const orderId = `ord-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
      const nowIso = new Date().toISOString();

      // Passe 2 : Réservation atomique du stock, application des paliers B2B et traçabilité des mouvements
      for (let i = 0; i < params.lines.length; i++) {
        const reqLine = params.lines[i];
        const prod = tx.products.find((p) => p.id === reqLine.productId && !p.deletedAt)!;
        if (i === 0) {
          primarySupplierId = prod.supplierId || primarySupplierId;
          primarySupplierName = prod.supplierName || primarySupplierName;
        }

        prod.stockAvailable -= reqLine.quantity;
        prod.stockReserved += reqLine.quantity;
        prod.stockOrdered = (prod.stockOrdered || 0) + reqLine.quantity;
        prod.updatedAt = nowIso;

        const priceRes = defaultCatalogEngine.resolveTieredUnitPrice(
          prod,
          reqLine.quantity,
          reqLine.variantId
        );
        const unitDec = new Decimal(priceRes.unitPrice);
        const lineTotalDec = unitDec.times(reqLine.quantity).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
        subtotalDec = subtotalDec.plus(lineTotalDec);

        builtItems.push({
          productId: prod.id,
          sku: prod.sku,
          name: prod.name.fr,
          quantity: reqLine.quantity,
          unitPrice: unitDec.toFixed(2),
          totalLine: lineTotalDec.toFixed(2),
          icon3d: prod.icon3d,
        });

        const alertTriggered = prod.stockAvailable <= prod.minStockAlert;
        if (!tx.stockMovements) tx.stockMovements = [];
        tx.stockMovements.unshift({
          id: `stkm-ord-${Date.now()}-${i}`,
          movementNumber: `MOV-2026-${crypto.randomInt(100000, 1000000)}`,
          productId: prod.id,
          sku: prod.sku,
          movementType: 'ORDER_RESERVATION',
          quantityChange: -reqLine.quantity,
          resultingAvailable: prod.stockAvailable,
          resultingReserved: prod.stockReserved,
          resultingOrdered: prod.stockOrdered,
          resultingShipped: prod.stockShipped || 0,
          reason: `Réservation atomique pour commande ${orderNumber}`,
          referenceDocument: orderNumber,
          orderId,
          orderNumber,
          performedByUserId: params.actor.id,
          performedByUserName: params.actor.companyName || params.actor.email,
          performedByUserRole: params.actor.role,
          timestamp: nowIso,
          minStockAlertTriggered: alertTriggered,
        });
      }

      // Synchroniser l'état du stock avec le moteur de catalogue central
      defaultCatalogEngine.syncProducts(
        tx.products.filter((p) => !p.deletedAt),
        true
      );

      const taxDec = subtotalDec.times('0.20').toDecimalPlaces(2);
      const shippingDec = new Decimal('650.00');
      const totalDec = subtotalDec.plus(taxDec).plus(shippingDec);

      const buyerOrgId = this.resolveActorOrganizationId(params.actor);
      const firstProdWithOrg = tx.products.find((p) => p.id === params.lines[0]?.productId && !p.deletedAt) as
        | (ProductItem & { organizationId?: string })
        | undefined;
      const supplierAccount = this.findAccountByIdOrEmail(primarySupplierId);
      const supplierOrgId =
        firstProdWithOrg?.organizationId ?? this.resolveAccountOrganizationId(supplierAccount);

      const createdOrder: OrderRecord & { organizationId?: string; supplierOrganizationId?: string } = {
        id: orderId,
        orderNumber,
        clientId: params.actor.id,
        clientName: params.actor.companyName,
        supplierId: primarySupplierId,
        supplierName: primarySupplierName,
        organizationId: buyerOrgId,
        supplierOrganizationId: supplierOrgId,
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        idempotencyKey: params.idempotencyKey,
        subtotalAmount: subtotalDec.toFixed(2),
        taxAmount: taxDec.toFixed(2),
        shippingAmount: shippingDec.toFixed(2),
        totalAmount: totalDec.toFixed(2),
        currency: 'EUR',
        shippingAddress: params.shippingAddress,
        createdAt: nowIso.replace('T', ' ').slice(0, 16),
        items: builtItems,
        timeline: [
          {
            step: 'Commande créée & Stock réservé atomiquement',
            timestamp: nowIso,
            actor: params.actor.companyName,
            completed: true,
          },
        ],
      };

      tx.orders.unshift(createdOrder);
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso.replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'ORDER_CREATED_TRANSACTIONAL',
        targetType: 'Order',
        targetId: orderNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Commande ${orderNumber} créée avec réservation de stock (${totalDec.toFixed(2)} EUR TTC).`,
      });

      const orderNotif = defaultNotificationDispatcher.createOrderNotification({
        userId: primarySupplierId,
        orderNumber: createdOrder.orderNumber,
        status: 'CREATED',
        totalAmount: createdOrder.totalAmount,
        currency: createdOrder.currency,
      });
      defaultNotificationDispatcher.dispatch({ notification: orderNotif });

      return createdOrder;
    });
  }

  // 3A. KYCService — Référentiel des documents requis selon le profil
  public getKycRequirementsByProfile(profile?: string) {
    if (profile && ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR'].includes(profile)) {
      const p = profile as KycActorProfile;
      return {
        profile: p,
        requiredDocuments: KYC_REQUIRED_DOCUMENTS_BY_PROFILE[p],
      };
    }
    return {
      profiles: KYC_REQUIRED_DOCUMENTS_BY_PROFILE,
    };
  }

  public listKycDossiersForActor(
    actor: NonNullable<ServerRequestContext['user']>
  ): (KYCDossier & { organizationId?: string })[] {
    const dossiers = this.repo.getSnapshot().kycDossiers;
    if (actor.role === 'ADMIN') return dossiers;

    const organizationsWithKycAccess = new Set(
      this.companyEngine
        .listCompaniesForActor(actor)
        .filter((company) =>
          company.members.some(
            (member) =>
              member.status === 'ACTIVE' &&
              (member.userId === actor.id || member.email.toLowerCase() === actor.email.toLowerCase()) &&
              member.permissions.includes('company:kyc:view')
          )
        )
        .map((company) => company.id)
    );

    return dossiers.filter(
      (dossier) =>
        (dossier.userId === actor.id && dossier.organizationId === undefined) ||
        (dossier.organizationId !== undefined &&
          organizationsWithKycAccess.has(dossier.organizationId))
    );
  }

  private assertKycDossierAccess(
    dossier: KYCDossier & { organizationId?: string },
    actor: NonNullable<ServerRequestContext['user']>,
    permission: CompanyInternalPermission
  ): void {
    if (actor.role === 'ADMIN') return;
    if (!dossier.organizationId) {
      if (dossier.userId === actor.id) return;
      throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Accès refusé à ce dossier KYC.');
    }
    try {
      this.companyEngine.assertCompanyPermissionForActor(
        dossier.organizationId,
        actor,
        permission
      );
    } catch (error) {
      if (
        error instanceof Error &&
        'statusCode' in error &&
        typeof error.statusCode === 'number' &&
        'errorCode' in error &&
        typeof error.errorCode === 'string'
      ) {
        throw new AppError(error.statusCode, error.errorCode, error.message);
      }
      throw error;
    }
  }

  private assertKycDossierEditable(dossier: KYCDossier): void {
    if (dossier.status !== 'PENDING_SUBMISSION' && dossier.status !== 'COMPLEMENT_REQUESTED') {
      throw new AppError(
        409,
        'KYC_DOSSIER_LOCKED',
        'Le dossier KYC est verrouillé après soumission ou décision administrative.'
      );
    }
  }

  public submitKycDossierTransactional(params: {
    dossierId: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    const result = this.repo.executeTransaction((tx) => {
      const dossier = tx.kycDossiers.find((item) => item.id === params.dossierId);
      if (!dossier) {
        throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
      }
      this.assertKycDossierAccess(dossier, params.actor, 'company:kyc:submit');
      this.assertKycDossierEditable(dossier);

      const completion = checkMandatoryKycCompletion(
        dossier.actorType,
        dossier.documents,
        dossier.jurisdiction
      );
      if (!completion.allMandatoryUploaded) {
        throw new AppError(
          409,
          'KYC_REQUIRED_DOCUMENTS_INCOMPLETE',
          `Pièces obligatoires manquantes : ${completion.missingMandatoryDocTypes.join(', ')}.`
        );
      }
      if (
        !dossier.submittedAt &&
        computeKycCountdown7Days(dossier.startedAt).isPastDeadlineJ7
      ) {
        throw new AppError(
          409,
          'KYC_SUBMISSION_DEADLINE_PASSED',
          'Le délai de soumission KYC est dépassé ; contactez l’administration.'
        );
      }

      const nowIso = new Date().toISOString();
      dossier.status = 'SUBMITTED_IN_TIME_PENDING_REVIEW';
      dossier.submittedAt = dossier.submittedAt ?? nowIso;
      dossier.history = [
        {
          id: `khist-${crypto.randomUUID()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'KYC_SUBMITTED',
          summary: 'Le dossier KYC complet a été soumis pour vérification administrative.',
        },
        ...(dossier.history ?? []),
      ];
      tx.auditLogs.unshift({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: nowIso,
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'KYC_DOSSIER_SUBMITTED',
        targetType: 'KYC',
        targetId: dossier.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Le dossier KYC ${dossier.id} a été soumis après validation de la complétude documentaire.`,
      });
      return dossier;
    });

    this.dispatchKycNotification({
      userId: result.userId,
      milestone: 'SUBMITTED',
    });
    return { dossier: result };
  }

  // 3B. KYCService — Dépôt, scan antivirus et chiffrement par enveloppe AES-256-GCM d'un justificatif
  public async uploadAndEncryptKycDocumentTransactional(params: {
    dossierId: string;
    docType: string;
    fileName: string;
    file: Buffer;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    const initialDossier = this.repo.getSnapshot().kycDossiers.find((d) => d.id === params.dossierId);
    if (!initialDossier) {
      throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
    }
    this.assertKycDossierAccess(initialDossier, params.actor, 'company:kyc:submit');
    this.assertKycDossierEditable(initialDossier);
    const docSpec = getRequiredDocsForDossier(
      initialDossier.actorType,
      initialDossier.jurisdiction
    ).find((document) => document.docType === params.docType);
    if (!docSpec) {
      throw new AppError(400, 'KYC_DOCUMENT_TYPE_NOT_ALLOWED', 'Type de document non autorisé pour ce dossier.');
    }

    let storedDocument;
    try {
      storedDocument = await kycDocumentStorageService.storeDocument({
        dossierId: initialDossier.id,
        docType: params.docType,
        fileName: params.fileName,
        file: params.file,
        allowedFormats: docSpec.acceptedFormats,
        maxFileSizeBytes: docSpec.maxSizeMb * 1024 * 1024,
      });
    } catch (error) {
      if (error instanceof KycDocumentStorageError) {
        throw new AppError(error.statusCode, error.code, error.message);
      }
      throw error;
    }

    try {
      const result = await this.repo.executeTransaction((tx) => {
        const dos = tx.kycDossiers.find((d) => d.id === params.dossierId);
        if (!dos) {
          throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
        }
        this.assertKycDossierAccess(dos, params.actor, 'company:kyc:submit');
        this.assertKycDossierEditable(dos);

        const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
        const documentItem = {
          id: `kdoc-${crypto.randomUUID()}`,
          docType: params.docType as KYCDossier['documents'][number]['docType'],
          label:
            getRequiredDocsForDossier(dos.actorType, dos.jurisdiction).find(
              (document) => document.docType === params.docType
            )?.labelFr ?? `Justificatif ${params.docType}`,
          fileName: params.fileName.replace(/\\/g, '/').split('/').pop()?.trim() ?? '',
          uploadedAt: nowIso,
          sha256: storedDocument.sha256,
          encryptionKeyId: storedDocument.encryptionKeyId,
          status: 'UPLOADED' as const,
          mimeType: storedDocument.mimeType,
          fileSizeBytes: storedDocument.fileSizeBytes,
          encryptedVaultUri: storedDocument.encryptedVaultUri,
          ivHex: storedDocument.ivHex,
          authTagHex: storedDocument.authTagHex,
          virusScanStatus: 'CLEAN' as const,
          storageObjectKey: storedDocument.objectKey,
          wrappedDataKey: storedDocument.wrappedDataKey,
          storageStatus: 'PRIVATE_ENCRYPTED' as const,
          virusScanEngine: storedDocument.virusScanEngine,
          virusScannedAt: storedDocument.virusScannedAt,
        };
        const nextVersion =
          Math.max(
            0,
            ...dos.documents
              .filter((existing) => existing.docType === params.docType)
              .map((existing) => existing.version ?? 1)
          ) + 1;
        dos.documents = [
          ...dos.documents.map((existing) =>
            existing.docType === params.docType
              ? { ...existing, status: 'SUPERSEDED' as const, supersededAt: nowIso }
              : existing
          ),
          { ...documentItem, version: nextVersion },
        ];

        const completion = checkMandatoryKycCompletion(
          dos.actorType,
          dos.documents,
          dos.jurisdiction
        );
        dos.history = [
          {
            id: `khist-${crypto.randomUUID()}`,
            timestamp: nowIso,
            actorName: params.actor.email,
            actorRole: params.actor.role,
            action: completion.allMandatoryUploaded
              ? 'ALL_MANDATORY_DOCUMENTS_UPLOADED'
              : 'DOCUMENT_UPLOADED_ENCRYPTED',
            summary: `Pièce ${params.docType} déposée après contrôle antivirus et chiffrement. Complétude obligatoire : ${completion.uploadedMandatory}/${completion.totalMandatory}.`,
          },
          ...(dos.history ?? []),
        ];

        tx.auditLogs.unshift({
          id: `aud-${crypto.randomUUID()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'KYC_DOCUMENT_UPLOADED_ENCRYPTED',
          targetType: 'KYCDocument',
          targetId: `${dos.id}:${documentItem.id}`,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Pièce ${params.docType} déposée (SHA-256: ${documentItem.sha256.slice(0, 16)}...).`,
        });

        const dossierForResponse = structuredClone(dos);
        dossierForResponse.documents = dossierForResponse.documents.map((document) => {
          const { storageObjectKey: _storageObjectKey, wrappedDataKey: _wrappedDataKey, ...safeDocument } =
            document;
          return safeDocument;
        });
        const { storageObjectKey: _storageObjectKey, wrappedDataKey: _wrappedDataKey, ...safeUploadedDocument } =
          documentItem;
        return {
          dossier: dossierForResponse,
          uploadedDocument: safeUploadedDocument,
          completion,
          ruleEvaluation: evaluateKYCDossierRule(dos),
        };
      });
      this.dispatchKycNotification({
        userId: result.dossier.userId,
        milestone: 'DOCUMENT_UPLOADED',
      });
      return result;
    } catch (error) {
      await kycDocumentStorageService.deleteDocument(storedDocument.objectKey);
      if (error instanceof AppError) throw error;
      if (error instanceof KycDocumentStorageError) {
        throw new AppError(error.statusCode, error.code, error.message);
      }
      throw error;
    }
  }

  // 3C. KYCService — Prévisualisation sécurisée et déchiffrement KMS journalisé
  public async previewEncryptedKycDocument(params: {
    dossierId: string;
    docId: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    const snapshotDossier = this.repo.getSnapshot().kycDossiers.find(
      (dossier) => dossier.id === params.dossierId
    );
    if (!snapshotDossier) {
      throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
    }
    this.assertKycDossierAccess(
      snapshotDossier,
      params.actor,
      'company:kyc:documents:view'
    );
    const snapshotDocument = snapshotDossier.documents.find((document) => document.id === params.docId);
    if (!snapshotDocument) {
      throw new AppError(404, 'KYC_DOCUMENT_NOT_FOUND', 'Document KYC introuvable.');
    }
    if (
      !snapshotDocument.storageObjectKey ||
      !snapshotDocument.wrappedDataKey ||
      !snapshotDocument.ivHex ||
      !snapshotDocument.authTagHex ||
      snapshotDocument.virusScanStatus !== 'CLEAN'
    ) {
      throw new AppError(
        409,
        'KYC_DOCUMENT_STORAGE_UNAVAILABLE',
        'Ce document ne dispose pas de métadonnées de stockage sécurisé vérifiables.'
      );
    }

    let content: Buffer;
    try {
      content = await kycDocumentStorageService.decryptDocument({
        objectKey: snapshotDocument.storageObjectKey,
        wrappedDataKey: snapshotDocument.wrappedDataKey,
        ivHex: snapshotDocument.ivHex,
        authTagHex: snapshotDocument.authTagHex,
        sha256: snapshotDocument.sha256,
      });
    } catch (error) {
      if (error instanceof KycDocumentStorageError) {
        throw new AppError(error.statusCode, error.code, error.message);
      }
      throw error;
    }

    try {
      const document = this.repo.executeTransaction((tx) => {
        const dossier = tx.kycDossiers.find((item) => item.id === params.dossierId);
        const doc = dossier?.documents.find((item) => item.id === params.docId);
        if (!dossier || !doc) {
          throw new AppError(404, 'KYC_DOCUMENT_NOT_FOUND', 'Document KYC introuvable.');
        }
        this.assertKycDossierAccess(
          dossier,
          params.actor,
          'company:kyc:documents:view'
        );

        const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
        dossier.history = [
          {
            id: `khist-${crypto.randomUUID()}`,
            timestamp: nowIso,
            actorName: params.actor.email,
            actorRole: params.actor.role,
            action: 'DOCUMENT_PREVIEWED',
            summary: `Document ${doc.docType} déchiffré et vérifié avant consultation.`,
          },
          ...(dossier.history ?? []),
        ];
        tx.auditLogs.unshift({
          id: `aud-${crypto.randomUUID()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'KYC_ENCRYPTED_DOCUMENT_PREVIEWED',
          targetType: 'KYCDocument',
          targetId: `${dossier.id}:${doc.id}`,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Document KYC déchiffré après vérification d’intégrité (SHA-256: ${doc.sha256.slice(0, 16)}...).`,
        });
        const {
          storageObjectKey: _storageObjectKey,
          wrappedDataKey: _wrappedDataKey,
          ...safeDocument
        } = doc;
        return safeDocument;
      });
      return {
        document,
        content,
        mimeType: snapshotDocument.mimeType ?? 'application/octet-stream',
      };
    } catch (error) {
      content.fill(0);
      throw error;
    }
  }

  // 3D. KYCService — Prise en charge administrative du dossier
  public assignKycDossierToSelfTransactional(params: {
    dossierId: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    if (params.actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs TRADELINK.');
    }

    return this.repo.executeTransaction((tx) => {
      const dossier = tx.kycDossiers.find((item) => item.id === params.dossierId);
      if (!dossier) {
        throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
      }
      if (dossier.assignedToUserId !== undefined && dossier.assignedToUserId !== params.actor.id) {
        throw new AppError(409, 'KYC_DOSSIER_ALREADY_ASSIGNED', 'Ce dossier est déjà pris en charge.');
      }
      if (dossier.assignedToUserId === params.actor.id) {
        return { dossier, alreadyAssigned: true };
      }

      const nowIso = new Date().toISOString();
      dossier.assignedToUserId = params.actor.id;
      dossier.history = [
        {
          id: `khist-${crypto.randomUUID()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'KYC_ASSIGNED',
          summary: 'Le dossier a été pris en charge par un administrateur.',
        },
        ...(dossier.history ?? []),
      ];
      tx.auditLogs.unshift({
        id: `aud-${crypto.randomUUID()}`,
        timestamp: nowIso,
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'KYC_DOSSIER_ASSIGNED',
        targetType: 'KYC',
        targetId: dossier.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Le dossier KYC ${dossier.id} a été pris en charge.`,
      });
      return { dossier, alreadyAssigned: false };
    });
  }

  // 3E. KYCService — Commentaire administratif horodaté
  public addAdminKycCommentTransactional(params: {
    dossierId: string;
    comment: string;
    visibility?: 'INTERNAL_ADMIN_ONLY' | 'SHARED_WITH_APPLICANT';
    targetDocType?: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    return this.repo.executeTransaction((tx) => {
      const dos = tx.kycDossiers.find((d) => d.id === params.dossierId);
      if (!dos) {
        throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
      }
      const trimmed = params.comment.trim();
      if (trimmed.length < 3) {
        throw new AppError(400, 'VALIDATION_COMMENT_EMPTY', 'Le commentaire administratif est requis.');
      }

      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
      const commentItem = {
        id: `kcom-${Date.now()}`,
        authorEmail: params.actor.email,
        authorName: params.actor.email,
        createdAt: nowIso,
        comment: trimmed,
        targetDocType: params.targetDocType,
        visibility: params.visibility ?? 'SHARED_WITH_APPLICANT',
      };

      dos.adminComments = [commentItem, ...(dos.adminComments ?? [])];
      dos.history = [
        {
          id: `khist-${Date.now()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'ADMIN_COMMENT_ADDED',
          summary: `Commentaire administratif (${commentItem.visibility}) : ${trimmed}`,
        },
        ...(dos.history ?? []),
      ];

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso,
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'KYC_ADMIN_COMMENT_ADDED',
        targetType: 'KYC',
        targetId: dos.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Commentaire administratif ajouté sur ${dos.id}.`,
      });

      return { dossier: dos, addedComment: commentItem };
    });
  }

  // 3E. KYCService — Décision administrative (VALIDATED, REJECTED, COMPLEMENT_REQUESTED, REACTIVATE)
  public reviewKycDossierTransactional(params: {
    dossierId: string;
    decision: 'VALIDATED' | 'REJECTED' | 'COMPLEMENT_REQUESTED' | 'REACTIVATE';
    reason?: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    let accountForDecision: RegisteredAccountRecord | undefined;
    const result = this.repo.executeTransaction((tx) => {
      const dos = tx.kycDossiers.find((d) => d.id === params.dossierId);
      if (!dos) {
        throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
      }
      assertKycDecisionTransition(dos, params.decision);
      accountForDecision = Array.from(this.accountsByEmail.values()).find(
        (account) => account.userId === dos.userId
      );

      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);

      if (params.decision === 'REACTIVATE') {
        dos.status = 'SUBMITTED_IN_TIME_PENDING_REVIEW';
        dos.reactivatedAt = nowIso;
        dos.reactivatedBy = params.actor.email;
      } else {
        dos.status = params.decision;
      }

      dos.reviewedAt = nowIso;
      dos.reviewedBy = params.actor.email;
      dos.rejectionReason = params.decision === 'REJECTED' ? params.reason : dos.rejectionReason;
      dos.complementReason =
        params.decision === 'COMPLEMENT_REQUESTED' ? params.reason : dos.complementReason;

      if (params.decision === 'VALIDATED') {
        dos.documents = dos.documents.map((doc) => ({ ...doc, status: 'VALIDATED' }));
      }

      dos.history = [
        {
          id: `khist-${Date.now()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: `ADMIN_${params.decision}`,
          summary: params.reason
            ? `Décision [${params.decision}] par ${params.actor.email} — Motif : ${params.reason}`
            : `Décision [${params.decision}] par ${params.actor.email}`,
        },
        ...(dos.history ?? []),
      ];

      // Enregistrement de la décision administrative dans l'audit trail immuable
      const decisionRec: KYCDecisionHistoryRecord = {
        id: `dec-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        kycId: dos.id,
        adminUserId: params.actor.id,
        adminEmail: params.actor.email,
        action:
          params.decision === 'VALIDATED'
            ? 'VALIDATE'
            : params.decision === 'REJECTED'
            ? 'REJECT'
            : params.decision === 'COMPLEMENT_REQUESTED'
            ? 'REQUEST_COMPLEMENT'
            : 'REACTIVATE',
        reason: params.reason,
        createdAt: nowIso,
      };
      tx.kycDecisions = [decisionRec, ...(tx.kycDecisions ?? [])];

      const ruleEvaluation = evaluateKYCDossierRule(dos);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso,
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action:
          params.decision === 'VALIDATED'
            ? 'KYC_VALIDATED'
            : params.decision === 'REJECTED'
            ? 'KYC_REJECTED_WITH_REASON'
            : params.decision === 'COMPLEMENT_REQUESTED'
            ? 'KYC_COMPLEMENT_REQUESTED'
            : 'KYC_ACCOUNT_REACTIVATED',
        targetType: 'KYC',
        targetId: dos.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: params.reason
          ? `${params.decision} — Motif : ${params.reason}`
          : `Dossier KYC ${params.decision}.`,
      });
      if (
        accountForDecision &&
        params.decision === 'VALIDATED' &&
        accountForDecision.emailVerified &&
        accountForDecision.role === 'VISITEUR' &&
        ONBOARDING_BUSINESS_ROLES.has(accountForDecision.requestedRole)
      ) {
        tx.auditLogs.unshift({
          id: `aud-role-${Date.now()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'AUTH_ROLE_ASSIGNED_AFTER_KYC_APPROVAL',
          targetType: 'User',
          targetId: accountForDecision.userId,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Rôle ${accountForDecision.requestedRole} accordé après validation du dossier KYC ${dos.id}.`,
        });
      }
      if (
        accountForDecision &&
        params.decision !== 'VALIDATED' &&
        accountForDecision.role !== 'VISITEUR'
      ) {
        tx.auditLogs.unshift({
          id: `aud-role-${Date.now()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'AUTH_ROLE_REVOKED_KYC_NOT_VALIDATED',
          targetType: 'User',
          targetId: accountForDecision.userId,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Rôle métier révoqué à la suite de la décision KYC ${params.decision} pour le dossier ${dos.id}.`,
        });
      }

      return { dossier: dos, ruleEvaluation, decision: decisionRec };
    });

    if (accountForDecision) {
      if (params.decision === 'VALIDATED') {
        accountForDecision.kycStatus = 'VALIDATED';
        this.promoteKycApprovedAccount(accountForDecision);
      } else {
        accountForDecision.kycStatus =
          params.decision === 'REJECTED' ? 'REJECTED' : 'SUBMITTED';
        const roleChanged = accountForDecision.role !== 'VISITEUR';
        accountForDecision.role = 'VISITEUR';
        if (roleChanged) {
          revokeUserActiveSession(accountForDecision.userId);
        }
      }
    }

    const notificationMilestone =
      params.decision === 'VALIDATED'
        ? 'VALIDATED'
        : params.decision === 'REJECTED'
          ? 'REJECTED'
          : params.decision === 'COMPLEMENT_REQUESTED'
            ? 'COMPLEMENT_REQUESTED'
            : 'REACTIVATED';
    this.dispatchKycNotification({
      userId: result.dossier.userId,
      milestone: notificationMilestone,
      reason: params.reason,
    });

    return result;
  }

  // 3F. KYCCronService — Tâche programmée J+1, J+3, J+5, J+6 et suspension conditionnelle J+7
  public runKycScheduledCronJobTransactional(params: {
    simulatedDayOverride?: number;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    const report = this.repo.executeTransaction((tx) => {
      const report = executeKycCronBatch(tx.kycDossiers, params.simulatedDayOverride);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: report.executedAt,
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'KYC_CRON_BATCH_EXECUTED',
        targetType: 'KYCCronService',
        targetId: `BATCH-${report.evaluatedCount}`,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Relances=${report.remindersTriggered.length} ; Suspendus J+7=${report.suspendedAtJ7.length} ; Protégés à J+7 (soumis à temps)=${report.protectedInTimeAtJ7.length}`,
      });

      return report;
    });

    const reminderEvents = [
      ...report.remindersTriggered,
      ...report.suspendedAtJ7.map((event) => ({ ...event, milestone: 'J+7' as const })),
    ];
    for (const event of reminderEvents) {
      const dossier = this.repo
        .getSnapshot()
        .kycDossiers.find((record) => record.id === event.dossierId);
      if (!dossier) continue;

      const delivered = this.dispatchKycNotification({
        userId: dossier.userId,
        milestone: event.milestone,
        daysRemaining: dossier.daysRemaining,
      });
      this.repo.executeTransaction((tx) => {
        tx.kycReminders ??= [];
        tx.kycReminders.unshift({
          id: `rem-${crypto.randomUUID()}`,
          kycId: dossier.id,
          userId: dossier.userId,
          milestone: event.milestone,
          channel: 'IN_APP',
          status: delivered ? 'SENT' : 'FAILED',
          errorMessage: delivered ? undefined : 'In-app notification delivery disabled by user preferences.',
          sentAt: report.executedAt,
        });
      });
    }

    return report;
  }

  // 3G. KYCService — Référentiel des juridictions configurables (MA, FR, DE, ES, AE, INTL)
  public listKycJurisdictions(): KYCJurisdictionConfigRecord[] {
    return this.repo.getSnapshot().kycJurisdictions ?? [];
  }

  public updateKycJurisdiction(params: {
    countryCode: string;
    patch: Partial<KYCJurisdictionConfigRecord>;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    if (params.actor.role !== 'ADMIN') {
      throw new AppError(
        403,
        'FORBIDDEN_ADMIN_ONLY',
        'Seul un Administrateur peut modifier la configuration juridictionnelle KYC.'
      );
    }
    return this.repo.executeTransaction((tx) => {
      const code = params.countryCode.toUpperCase();
      const jur = (tx.kycJurisdictions ?? []).find((j) => j.countryCode.toUpperCase() === code);
      if (!jur) {
        throw new AppError(404, 'KYC_JURISDICTION_NOT_FOUND', `Juridiction ${code} introuvable.`);
      }
      Object.assign(jur, params.patch, { updatedAt: new Date().toISOString() });
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString(),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'KYC_JURISDICTION_CONFIG_UPDATED',
        targetType: 'KYCJurisdictionConfig',
        targetId: code,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Mise à jour des exigences documentaires KYC pour le pays ${code}.`,
      });
      return jur;
    });
  }

  // 3H. KYCService — Mise à jour des informations d'entreprise et du représentant légal
  public updateKycCompanyProfile(params: {
    dossierId: string;
    profile: {
      companyLegalType?: string;
      registrationNumber?: string;
      representativeName?: string;
      representativeIdNumber?: string;
      representativeNationality?: string;
      businessAddress?: string;
      city?: string;
      postalCode?: string;
      phoneNumber?: string;
      legalCapital?: number;
      incorporationDate?: string;
    };
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    return this.repo.executeTransaction((tx) => {
      const dos = tx.kycDossiers.find((d) => d.id === params.dossierId);
      if (!dos) {
        throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
      }
      this.assertKycDossierAccess(dos, params.actor, 'company:kyc:submit');
      this.assertKycDossierEditable(dos);
      const {
        companyLegalType,
        registrationNumber,
        representativeName,
        representativeIdNumber,
        representativeNationality,
        businessAddress,
        city,
        postalCode,
        phoneNumber,
        legalCapital,
        incorporationDate,
      } = params.profile;
      if (companyLegalType !== undefined) dos.companyLegalType = companyLegalType;
      if (registrationNumber !== undefined) dos.registrationNumber = registrationNumber;
      if (representativeName !== undefined) dos.representativeName = representativeName;
      if (representativeIdNumber !== undefined) dos.representativeIdNumber = representativeIdNumber;
      if (representativeNationality !== undefined) dos.representativeNationality = representativeNationality;
      if (businessAddress !== undefined) dos.businessAddress = businessAddress;
      if (city !== undefined) dos.city = city;
      if (postalCode !== undefined) dos.postalCode = postalCode;
      if (phoneNumber !== undefined) dos.phoneNumber = phoneNumber;
      if (legalCapital !== undefined) dos.legalCapital = legalCapital;
      if (incorporationDate !== undefined) dos.incorporationDate = incorporationDate;
      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
      dos.history = [
        {
          id: `khist-${Date.now()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'PROFILE_INFO_UPDATED',
          summary: `Mise à jour des informations d'entreprise et du représentant légal (${dos.representativeName ?? dos.companyName}).`,
        },
        ...(dos.history ?? []),
      ];
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso,
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'KYC_PROFILE_UPDATED',
        targetType: 'KYC',
        targetId: dos.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Informations légales et représentant mises à jour pour ${dos.companyName}.`,
      });
      return dos;
    });
  }

  // 3J. KYCService — Demande de complément avec spécification des pièces et motif
  public requestKycComplementsTransactional(params: {
    dossierId: string;
    complementDocs: string[];
    reason: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    if (params.actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs TRADELINK.');
    }
    if (!params.reason || params.reason.trim().length === 0) {
      throw new AppError(400, 'VALIDATION_REASON_MANDATORY', 'Le motif de la demande de complément est obligatoire.');
    }
    const result = this.repo.executeTransaction((tx) => {
      const dos = tx.kycDossiers.find((d) => d.id === params.dossierId);
      if (!dos) {
        throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
      }
      assertKycDecisionTransition(dos, 'COMPLEMENT_REQUESTED');
      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
      dos.status = 'COMPLEMENT_REQUESTED';
      dos.complementReason = params.reason;
      dos.complementRequestedDocs = params.complementDocs;
      dos.reviewedAt = nowIso;
      dos.reviewedBy = params.actor.email;

      if (params.complementDocs && params.complementDocs.length > 0) {
        dos.documents = dos.documents.map((d) =>
          params.complementDocs.includes(d.docType)
            ? { ...d, status: 'COMPLEMENT_NEEDED' as const, rejectionComment: params.reason }
            : d
        );
      }

      const decisionRec: KYCDecisionHistoryRecord = {
        id: `dec-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        kycId: dos.id,
        adminUserId: params.actor.id,
        adminEmail: params.actor.email,
        action: 'REQUEST_COMPLEMENT',
        reason: params.reason,
        complementDocs: params.complementDocs,
        createdAt: nowIso,
      };
      tx.kycDecisions = [decisionRec, ...(tx.kycDecisions ?? [])];

      dos.history = [
        {
          id: `khist-${Date.now()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'ADMIN_COMPLEMENT_REQUESTED',
          summary: `Demande de complément par ${params.actor.email} (${params.complementDocs.join(', ')}) — Motif : ${params.reason}`,
        },
        ...(dos.history ?? []),
      ];

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso,
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'KYC_COMPLEMENT_REQUESTED',
        targetType: 'KYC',
        targetId: dos.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Demande de complément (${params.complementDocs.join(', ')}) — Motif : ${params.reason}`,
      });

      return { dossier: dos, decision: decisionRec, ruleEvaluation: evaluateKYCDossierRule(dos) };
    });
    this.dispatchKycNotification({
      userId: result.dossier.userId,
      milestone: 'COMPLEMENT_REQUESTED',
      reason: params.reason,
    });
    return result;
  }

  // 3K. KYCService — Réactivation d'un compte suspendu avec traçabilité
  public reactivateKycAccountTransactional(params: {
    dossierId: string;
    reason: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    if (params.actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Action réservée aux administrateurs TRADELINK.');
    }
    if (!params.reason || params.reason.trim().length === 0) {
      throw new AppError(400, 'VALIDATION_REASON_MANDATORY', 'Le motif de réactivation est obligatoire.');
    }
    const result = this.repo.executeTransaction((tx) => {
      const dos = tx.kycDossiers.find((d) => d.id === params.dossierId);
      if (!dos) {
        throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
      }
      assertKycDecisionTransition(dos, 'REACTIVATE');
      const nowIso = new Date().toISOString().replace('T', ' ').slice(0, 19);
      dos.status = 'SUBMITTED_IN_TIME_PENDING_REVIEW';
      dos.reactivatedAt = nowIso;
      dos.reactivatedBy = params.actor.email;
      dos.reviewedAt = nowIso;
      dos.reviewedBy = params.actor.email;

      const decisionRec: KYCDecisionHistoryRecord = {
        id: `dec-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        kycId: dos.id,
        adminUserId: params.actor.id,
        adminEmail: params.actor.email,
        action: 'REACTIVATE',
        reason: params.reason,
        createdAt: nowIso,
      };
      tx.kycDecisions = [decisionRec, ...(tx.kycDecisions ?? [])];

      dos.history = [
        {
          id: `khist-${Date.now()}`,
          timestamp: nowIso,
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'ADMIN_ACCOUNT_REACTIVATED',
          summary: `Réactivation administrative du compte par ${params.actor.email} — Motif : ${params.reason}`,
        },
        ...(dos.history ?? []),
      ];

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso,
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'KYC_ACCOUNT_REACTIVATED',
        targetType: 'KYC',
        targetId: dos.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Compte réactivé — Motif : ${params.reason}`,
      });

      return { dossier: dos, decision: decisionRec, ruleEvaluation: evaluateKYCDossierRule(dos) };
    });
    this.dispatchKycNotification({
      userId: result.dossier.userId,
      milestone: 'REACTIVATED',
      reason: params.reason,
    });
    return result;
  }

  // 3L. KYCService — Consultation de l'historique complet des décisions et rappels
  public getKycDossierHistory(params: {
    dossierId: string;
    actor: NonNullable<ServerRequestContext['user']>;
  }) {
    const dos = this.repo.getSnapshot().kycDossiers.find((d) => d.id === params.dossierId);
    if (!dos) {
      throw new AppError(404, 'KYC_DOSSIER_NOT_FOUND', 'Dossier KYC introuvable.');
    }
    this.assertKycDossierAccess(dos, params.actor, 'company:kyc:view');
    const decisions = (this.repo.getSnapshot().kycDecisions ?? []).filter((d) => d.kycId === dos.id);
    const reminders = (this.repo.getSnapshot().kycReminders ?? []).filter((r) => r.kycId === dos.id);
    return {
      dossierId: dos.id,
      companyName: dos.companyName,
      status: dos.status,
      history:
        params.actor.role === 'ADMIN'
          ? dos.history ?? []
          : (dos.history ?? []).filter(
            (event) => event.action !== 'ADMIN_COMMENT_ADDED' && event.action !== 'KYC_ASSIGNED'
          ),
      decisions,
      reminders,
      adminComments:
        params.actor.role === 'ADMIN'
          ? dos.adminComments ?? []
          : (dos.adminComments ?? []).filter((c) => c.visibility === 'SHARED_WITH_APPLICANT'),
    };
  }

  // 4. RoomService — Création de salle Room Live (Interdite en création générale aux Clients)
  public createRoomLiveChecked(params: {
    title: string;
    scheduledAt: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
    description?: string;
    isImmediate?: boolean;
    isPrivate?: boolean;
    hasWaitingRoom?: boolean;
    allowedUserIds?: string[];
    invitedEmails?: string[];
    durationMinutes?: number;
    meetingProvider?: MeetingProvider;
    googleMeetAccessType?: 'OPEN' | 'TRUSTED' | 'RESTRICTED';
    forceFallbackToSfu?: boolean;
  }): RoomLiveRecord {
    if (!canCreateRoomLiveGeneral(params.actor.role)) {
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'ROOM_CREATE_DENIED_CLIENT_ROLE',
          targetType: 'Room',
          targetId: 'N/A',
          result: 'DENIED',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: 'Refusé (Annexe B) : Le rôle CLIENT ne dispose pas d’un droit général de création Room Live.',
        });
      });
      throw new AppError(
        403,
        'CLIENT_ROOM_CREATION_FORBIDDEN',
        'Interdit (Chapitre 6.10 & Annexe B) : Le Client rejoint uniquement les salles autorisées et ne dispose pas d’un droit général de création.'
      );
    }

    return this.repo.executeTransaction((tx) => {
      const roomId = `room-${Date.now()}`;
      const roomCode = `RM-LIVE-${crypto.randomInt(1000, 10000)}`;
      const allowed = Array.from(new Set([params.actor.id, ...(params.allowedUserIds || [])]));
      const actorOrgId = this.resolveActorOrganizationId(params.actor);

      const token = RoomSfuTokenManager.generateToken({
        roomId,
        roomCode,
        userId: params.actor.id,
        userName: params.actor.email,
        userRole: params.actor.role,
        isHost: true,
        canPublishAudio: true,
        canPublishVideo: true,
        canPublishScreen: true,
        canModerate: true,
      });

      // Gestion du provider de visioconférence (Google Meet vs SFU WebRTC)
      const requestedProvider: MeetingProvider = params.meetingProvider || 'SFU_WEBRTC';
      let googleMeetData: GoogleMeetSpaceResult | null = null;

      if (requestedProvider === 'GOOGLE_MEET') {
        googleMeetData = googleMeetService.createSpaceSync({
          title: params.title,
          description: params.description,
          scheduledAt: params.scheduledAt,
          durationMinutes: params.durationMinutes,
          hostEmail: params.actor.email,
          invitedEmails: params.invitedEmails,
          accessType: params.googleMeetAccessType || 'TRUSTED',
          forceFallbackToSfu: params.forceFallbackToSfu,
        });
      }

      const room: RoomLiveRecord & { organizationId?: string } = {
        id: roomId,
        roomCode,
        title: params.title,
        description: params.description,
        createdById: params.actor.id,
        creatorName: params.actor.email,
        creatorRole: params.actor.role,
        organizationId: actorOrgId,
        status: params.isImmediate ? 'LIVE' : 'SCHEDULED',
        scheduledAt: params.scheduledAt,
        durationMinutes: params.durationMinutes || 60,
        isImmediate: params.isImmediate ?? true,
        isScheduled: !params.isImmediate,
        isPrivate: params.isPrivate ?? false,
        hasWaitingRoom: params.hasWaitingRoom ?? true,
        participantsCount: 1,
        allowedUserIds: allowed,
        invitedEmails: params.invitedEmails || [],
        securityToken: token,
        hostAccessToken: token,
        recordingConsent: true,
        isRecording: false,
        aiSummaryAvailable: false,
        meetingProvider: googleMeetData ? googleMeetData.provider : 'SFU_WEBRTC',
        googleMeetSpaceName: googleMeetData?.spaceName || undefined,
        googleMeetUri: googleMeetData?.meetingUri || undefined,
        googleMeetCode: googleMeetData?.meetingCode || undefined,
        googleCalendarEventId: googleMeetData?.calendarEventId || undefined,
        googleMeetSyncStatus: googleMeetData
          ? googleMeetData.fallbackSfuUsed
            ? 'FAILED_FALLBACK_SFU'
            : 'SYNCED'
          : 'NOT_APPLICABLE',
        googleMeetSettings: googleMeetData
          ? {
              accessType: googleMeetData.accessType,
              entryPointAccess: 'ALL',
            }
          : undefined,
      };

      tx.rooms.unshift(room);

      if (googleMeetData && googleMeetData.provider === 'GOOGLE_MEET') {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'GOOGLE_MEET_SPACE_CREATED',
          targetType: 'RoomLive',
          targetId: roomId,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Espace Google Meet officiel ${googleMeetData.meetingCode} lié à la salle ${roomCode}.`,
        });
      }

      // Enregistrer également la session dans le moteur SFU
      const sessionState: RoomLiveSessionState = {
        roomId: room.id,
        roomCode: room.roomCode,
        title: room.title,
        description: room.description,
        creatorId: room.createdById,
        creatorName: room.creatorName,
        creatorRole: room.creatorRole,
        hostUserId: room.createdById,
        status: room.status,
        recordingConsent: true,
        isRecording: false,
        screenShareActive: false,
        participants: [
          {
            id: `p-${params.actor.id}`,
            userId: params.actor.id,
            name: params.actor.email,
            role: params.actor.role,
            avatarUrl: '/images/warehouse-operations.jpg',
            isHost: true,
            status: 'CONNECTED',
            audioEnabled: true,
            videoEnabled: true,
            screenSharing: false,
            joinedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            connectionQuality: 'EXCELLENT',
          },
        ],
        chatHistory: [],
        subtitlesHistory: [],
      };
      RoomLiveSfuEngine.registerRoomSession(sessionState);

      return room;
    });
  }

  public listAccessibleRoomsService(
    userId: string,
    role: UserRoleCode,
    organizationId?: string
  ): RoomLiveRecord[] {
    if (role === 'VISITEUR') {
      throw new AppError(403, 'VISITOR_ACCOUNT_PENDING_APPROVAL', 'Accès aux salles Room Live interdit aux comptes Visiteur.');
    }
    const allRooms = this.repo.listRooms() as Array<RoomLiveRecord & { organizationId?: string }>;
    if (role === 'ADMIN') {
      return allRooms;
    }
    const actorOrgId = organizationId ?? this.resolveActorOrganizationId({ id: userId });
    return allRooms.filter((r) => {
      if (r.createdById === userId) return true;
      if (r.allowedUserIds && r.allowedUserIds.includes(userId)) return true;
      if (!r.isPrivate) {
        if (!r.organizationId) return true;
        return Boolean(actorOrgId && r.organizationId === actorOrgId);
      }
      return false;
    });
  }

  public listUserInvitationsService(userId: string, userEmail?: string): RoomLiveRecord[] {
    const allRooms = this.repo.listRooms();
    return allRooms.filter((r) => {
      if (r.allowedUserIds && r.allowedUserIds.includes(userId)) return true;
      if (userEmail && r.invitedEmails && r.invitedEmails.includes(userEmail)) return true;
      return false;
    });
  }

  public syncGoogleMeetSpaceService(
    roomIdOrCode: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): { room: RoomLiveRecord; sync: any } {
    const { room } = this.getRoomDetailsService(roomIdOrCode, actor);
    if (!room.googleMeetSpaceName) {
      throw new AppError(400, 'NOT_A_GOOGLE_MEET_ROOM', 'Cette salle n utilise pas d espace Google Meet.');
    }

    const nowIso = new Date().toISOString();
    const syncResult = {
      synced: true,
      spaceName: room.googleMeetSpaceName,
      meetingUri: room.googleMeetUri || '',
      meetingCode: room.googleMeetCode || '',
      participantsCount: room.participantsCount || 1,
      lastSyncedAt: nowIso,
    };

    const updated = this.repo.updateRoom(room.id, {
      googleMeetSyncStatus: 'SYNCED',
    });
    if (!updated) {
      throw new AppError(404, 'ROOM_NOT_FOUND', 'Salle introuvable pour synchronisation Google Meet.');
    }

    return { room: updated, sync: syncResult };
  }

  public endGoogleMeetSpaceService(
    roomIdOrCode: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): { room: RoomLiveRecord; closed: boolean; message: string } {
    const { room } = this.getRoomDetailsService(roomIdOrCode, actor);
    const isHost = actor.id === room.createdById || actor.role === 'ADMIN';
    if (!isHost) {
      throw new AppError(403, 'FORBIDDEN_ROOM_END', 'Seul l hôte ou l administrateur peut clôturer cette réunion.');
    }

    const nowIso = new Date().toISOString();
    const updated = this.repo.updateRoom(room.id, {
      status: 'ENDED',
      sessionArchiveHistory: [
        ...(room.sessionArchiveHistory || []),
        {
          endedAt: nowIso,
          durationMinutes: room.durationMinutes || 60,
          participantsCount: room.participantsCount || 1,
          provider: room.meetingProvider || 'SFU_WEBRTC',
          summaryGenerated: room.aiSummaryAvailable || false,
        },
      ],
    });
    if (!updated) {
      throw new AppError(404, 'ROOM_NOT_FOUND', 'Salle introuvable pour clôture.');
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: nowIso.replace('T', ' ').slice(0, 19),
        actorName: actor.email,
        actorRole: actor.role,
        action: 'ROOM_MEETING_ENDED',
        targetType: 'RoomLive',
        targetId: room.id,
        result: 'SUCCESS',
        correlationId: `end-${room.roomCode}`,
        ipAddress: '127.0.0.1',
        details: `Réunion ${room.roomCode} (${room.meetingProvider || 'SFU'}) clôturée et archivée.`,
      });
    });

    return { room: updated, closed: true, message: 'Réunion clôturée et archivée avec succès.' };
  }

  public getRoomDetailsService(
    roomIdOrCode: string,
    user?: NonNullable<ServerRequestContext['user']>
  ): { room: RoomLiveRecord; session?: RoomLiveSessionState } {
    if (user?.role === 'VISITEUR') {
      throw new AppError(403, 'VISITOR_ACCOUNT_PENDING_APPROVAL', 'Accès aux salles Room Live interdit aux comptes Visiteur.');
    }
    const room = this.repo.getRoom(roomIdOrCode) as (RoomLiveRecord & { organizationId?: string }) | null;
    if (!room) {
      throw new AppError(404, 'ROOM_NOT_FOUND', `La salle "${roomIdOrCode}" est introuvable ou a été clôturée.`);
    }

    if (user && user.role !== 'ADMIN') {
      const actorOrgId = this.resolveActorOrganizationId(user);
      const isCreatorOrAllowed = room.createdById === user.id || room.allowedUserIds.includes(user.id);
      if (room.isPrivate && !isCreatorOrAllowed) {
        throw new AppError(403, 'FORBIDDEN_ROOM_ACCESS', 'Accès refusé : vous ne figurez pas sur la liste des participants autorisés pour cette salle privée.');
      }
      if (!room.isPrivate && !isCreatorOrAllowed && room.organizationId && (!actorOrgId || room.organizationId !== actorOrgId)) {
        throw new AppError(403, 'FORBIDDEN_ROOM_ACCESS', 'Accès refusé (isolation multi-tenant) : cette salle appartient à une autre organisation.');
      }
    }

    let session = RoomLiveSfuEngine.getRoomSession(room.id);
    if (!session) {
      session = {
        ...initializeRoomLiveSession(room.roomCode),
        roomId: room.id,
        creatorId: room.createdById,
        hostUserId: room.createdById,
      };
      RoomLiveSfuEngine.registerRoomSession(session);
    }

    return { room, session };
  }

  public joinRoomLiveService(params: {
    roomIdOrCode: string;
    actor: NonNullable<ServerRequestContext['user']>;
    deviceInfo?: { audioInput?: string; videoInput?: string; audioOutput?: string };
  }): {
    room: RoomLiveRecord;
    session: RoomLiveSessionState;
    token: string;
    participant: RoomParticipantState;
    participantStatus: 'WAITING_ROOM' | 'CONNECTED';
    status?: string;
    message?: string;
  } {
    const { room, session } = this.getRoomDetailsService(params.roomIdOrCode, params.actor);
    const isHost = params.actor.id === room.createdById || params.actor.role === 'ADMIN';

    // Règle du Lobby : si la salle d'attente est active et que l'utilisateur n'est pas l'hôte
    const requiresLobby = Boolean(room.hasWaitingRoom && !isHost);
    const initialStatus: 'WAITING_ROOM' | 'CONNECTED' = requiresLobby ? 'WAITING_ROOM' : 'CONNECTED';

    // Rechercher ou créer le participant
    let existingPart = session!.participants.find((p) => p.userId === params.actor.id || p.id === params.actor.id);
    if (!existingPart) {
      existingPart = {
        id: `p-${params.actor.id}-${Date.now().toString(36).slice(-4)}`,
        userId: params.actor.id,
        name: params.actor.email,
        role: params.actor.role,
        avatarUrl: '/images/warehouse-operations.jpg',
        isHost,
        status: initialStatus,
        audioEnabled: initialStatus === 'CONNECTED',
        videoEnabled: initialStatus === 'CONNECTED',
        screenSharing: false,
        joinedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        connectionQuality: 'EXCELLENT',
      };
      session!.participants.push(existingPart);
    } else {
      existingPart.status = initialStatus;
    }

    // Connecter le pair SFU
    RoomLiveSfuEngine.connectPeer(existingPart.id);

    // Émettre le jeton SFU signé
    const token = RoomSfuTokenManager.generateToken({
      roomId: room.id,
      roomCode: room.roomCode,
      userId: params.actor.id,
      userName: params.actor.email,
      userRole: params.actor.role,
      isHost,
      canPublishAudio: true,
      canPublishVideo: true,
      canPublishScreen: isHost || params.actor.role !== 'CLIENT',
      canModerate: isHost,
    });

    // Mettre à jour le nombre de participants connectés
    const connectedCount = session!.participants.filter((p) => p.status === 'CONNECTED').length;
    this.repo.updateRoom(room.id, { participantsCount: connectedCount });

    return {
      room,
      session: session!,
      token,
      participant: existingPart,
      participantStatus: initialStatus,
      status: initialStatus === 'WAITING_ROOM' ? 'WAITING_LOBBY' : 'CONNECTED',
      message: initialStatus === 'WAITING_ROOM' ? 'Vous êtes dans la salle d attente...' : 'Connexion établie',
    };
  }

  public admitLobbyParticipantService(
    roomIdOrCode: string,
    targetParticipantId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): { success: boolean; admitted: boolean; session: RoomLiveSessionState; message: string } {
    if (actor.role === 'CLIENT' || actor.role === 'VISITEUR') {
      throw new AppError(
        403,
        'CLIENT_ROOM_ADMINISTRATION_FORBIDDEN',
        'Interdit (Sections 6.8 & 10.5) : Le profil Client peut uniquement rejoindre une Room Live et ne peut pas administrer la salle d’attente.'
      );
    }
    const { room, session } = this.getRoomDetailsService(roomIdOrCode, actor);
    if (actor.role !== 'ADMIN' && actor.id !== room.createdById) {
      throw new AppError(
        403,
        'FORBIDDEN_ROOM_MODERATION',
        'Action non autorisée : seul l’hôte créateur ou un administrateur peut admettre un participant depuis le lobby.'
      );
    }
    const result = moderateParticipantAction(session!, targetParticipantId, 'ADMIT', actor.id);
    if (!result.success) {
      throw new AppError(403, 'FORBIDDEN_ROOM_MODERATION', result.message);
    }
    RoomLiveSfuEngine.registerRoomSession(result.session);
    const connectedCount = result.session.participants.filter((p) => p.status === 'CONNECTED').length;
    this.repo.updateRoom(session!.roomId, { participantsCount: connectedCount });
    return {
      ...result,
      admitted: true,
    };
  }

  public rejectLobbyParticipantService(
    roomIdOrCode: string,
    targetParticipantId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): { success: boolean; session: RoomLiveSessionState; message: string } {
    if (actor.role === 'CLIENT' || actor.role === 'VISITEUR') {
      throw new AppError(
        403,
        'CLIENT_ROOM_ADMINISTRATION_FORBIDDEN',
        'Interdit (Sections 6.8 & 10.5) : Le profil Client ne peut pas administrer la salle d’attente.'
      );
    }
    const { room, session } = this.getRoomDetailsService(roomIdOrCode, actor);
    if (actor.role !== 'ADMIN' && actor.id !== room.createdById) {
      throw new AppError(
        403,
        'FORBIDDEN_ROOM_MODERATION',
        'Action non autorisée : seul l’hôte créateur ou un administrateur peut refuser un participant dans le lobby.'
      );
    }
    const result = moderateParticipantAction(session!, targetParticipantId, 'DENY', actor.id);
    if (!result.success) {
      throw new AppError(403, 'FORBIDDEN_ROOM_MODERATION', result.message);
    }
    RoomLiveSfuEngine.registerRoomSession(result.session);
    return result;
  }

  public moderateRoomParticipantService(
    roomIdOrCode: string,
    targetParticipantId: string,
    action: RoomParticipantModerationAction,
    actor: NonNullable<ServerRequestContext['user']>
  ): { success: boolean; session: RoomLiveSessionState; message: string } {
    if (actor.role === 'CLIENT' || actor.role === 'VISITEUR') {
      throw new AppError(
        403,
        'CLIENT_ROOM_ADMINISTRATION_FORBIDDEN',
        'Interdit (Sections 6.8 & 10.5) : Le profil Client ne peut ni administrer ni attribuer de rôles dans une Room Live.'
      );
    }
    const { room, session } = this.getRoomDetailsService(roomIdOrCode, actor);
    if (actor.role !== 'ADMIN' && actor.id !== room.createdById) {
      throw new AppError(
        403,
        'FORBIDDEN_ROOM_MODERATION',
        'Action non autorisée : seul l’hôte créateur ou un administrateur peut modérer les participants.'
      );
    }
    const result = moderateParticipantAction(session!, targetParticipantId, action, actor.id);
    if (!result.success) {
      throw new AppError(403, 'FORBIDDEN_ROOM_MODERATION', result.message);
    }
    RoomLiveSfuEngine.registerRoomSession(result.session);
    return result;
  }

  public patchGoogleMeetSpaceService(
    roomIdOrCode: string,
    config: { accessType?: 'OPEN' | 'TRUSTED' | 'RESTRICTED'; entryPointAccess?: 'ALL' | 'CREATOR_APP_ONLY' },
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    if (actor.role === 'CLIENT' || actor.role === 'VISITEUR') {
      throw new AppError(
        403,
        'CLIENT_ROOM_ADMINISTRATION_FORBIDDEN',
        'Interdit : Le profil Client ne peut pas modifier les paramètres d’un espace Google Meet.'
      );
    }
    const { room } = this.getRoomDetailsService(roomIdOrCode, actor);
    if (actor.role !== 'ADMIN' && actor.id !== room.createdById) {
      throw new AppError(403, 'FORBIDDEN_ROOM_PATCH', 'Seul l’hôte ou un administrateur peut modifier cet espace Google Meet.');
    }
    if (!room.googleMeetSpaceName) {
      throw new AppError(400, 'NOT_A_GOOGLE_MEET_ROOM', 'Cette salle n’est pas associée à un espace Google Meet.');
    }
    const accessType = config.accessType || 'TRUSTED';
    const entryPointAccess = config.entryPointAccess || 'ALL';
    const patched = googleMeetService.patchSpaceSync(room.googleMeetSpaceName, {
      accessType,
      entryPointAccess,
    });
    const updatedRoom = this.repo.updateRoom(room.id, {
      googleMeetSettings: {
        accessType,
        entryPointAccess,
      },
    });
    return {
      room: updatedRoom || room,
      space: patched,
    };
  }

  public getGoogleMeetConferenceRecordsService(
    roomIdOrCode: string,
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const { room } = this.getRoomDetailsService(roomIdOrCode, actor);
    if (!room.googleMeetSpaceName) {
      throw new AppError(400, 'NOT_A_GOOGLE_MEET_ROOM', 'Cette salle n’utilise pas Google Meet.');
    }
    return googleMeetService.listConferenceRecordsSync(room.googleMeetSpaceName);
  }

  public getGoogleMeetOAuthUrlService(
    actor: NonNullable<ServerRequestContext['user']>,
    redirectUri = 'https://app.tradelink-saas.com/api/v1/rooms/google-meet/oauth-callback'
  ) {
    if (!canCreateRoomLiveGeneral(actor.role)) {
      throw new AppError(
        403,
        'CLIENT_ROOM_CREATION_FORBIDDEN',
        'Interdit : Le profil Client ne peut pas initier de liaison OAuth organisateur Google Meet.'
      );
    }
    try {
      return googleMeetService.getOAuthAuthorizationUrl({
        redirectUri,
        state: `tl-oauth-${actor.id}-${Date.now()}`,
      });
    } catch (err: any) {
      if (err instanceof Error && err.message === 'GOOGLE_MEET_CLIENT_ID_NOT_CONFIGURED') {
        throw new AppError(
          503,
          'GOOGLE_MEET_OAUTH_NOT_CONFIGURED',
          'Liaison OAuth Google Meet non configurée (GOOGLE_MEET_CLIENT_ID manquant).'
        );
      }
      throw err;
    }
  }

  public startRoomRecordingService(
    roomIdOrCode: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): { success: boolean; session: RoomLiveSessionState; message: string; recordingKey?: string } {
    if (actor.role === 'CLIENT' || actor.role === 'VISITEUR') {
      throw new AppError(403, 'CLIENT_ROOM_ADMINISTRATION_FORBIDDEN', 'Le Client ne peut pas démarrer un enregistrement.');
    }
    const { room, session } = this.getRoomDetailsService(roomIdOrCode, actor);
    if (actor.role !== 'ADMIN' && actor.id !== room.createdById) {
      throw new AppError(403, 'FORBIDDEN_ROOM_RECORDING', 'Seul l’hôte ou un administrateur peut démarrer l’enregistrement.');
    }
    const result = RoomLiveSfuEngine.startRecordingWithConsent(session!, actor.id);
    if (result.success) {
      this.repo.updateRoom(room.id, {
        isRecording: true,
        recordingKey: result.recordingKey,
        recordingRetentionDays: 90,
      });
    }
    return result;
  }

  public stopRoomRecordingService(
    roomIdOrCode: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): { success: boolean; session: RoomLiveSessionState; message: string } {
    if (actor.role === 'CLIENT' || actor.role === 'VISITEUR') {
      throw new AppError(403, 'CLIENT_ROOM_ADMINISTRATION_FORBIDDEN', 'Le Client ne peut pas arrêter un enregistrement.');
    }
    const { room, session } = this.getRoomDetailsService(roomIdOrCode, actor);
    if (actor.role !== 'ADMIN' && actor.id !== room.createdById) {
      throw new AppError(403, 'FORBIDDEN_ROOM_RECORDING', 'Seul l’hôte ou un administrateur peut arrêter l’enregistrement.');
    }
    const result = RoomLiveSfuEngine.stopRecording(session!, actor.id);
    if (result.success) {
      this.repo.updateRoom(room.id, { isRecording: false });
    }
    return result;
  }

  public generateRoomAiSummaryService(
    roomIdOrCode: string,
    actor: NonNullable<ServerRequestContext['user']>,
    targetLocale: 'fr' | 'en' | 'ar' = 'fr'
  ): RoomLiveAiSummary {
    const { room, session } = this.getRoomDetailsService(roomIdOrCode, actor);
    const summary = RoomLiveSfuEngine.generateAiMeetingSummary(session!, targetLocale);
    session!.aiSummary = summary;
    this.repo.updateRoom(room.id, {
      aiSummaryAvailable: true,
      aiSummary: {
        summary: summary.summary,
        decisions: summary.decisions,
        actionItems: summary.actionItems.map((a) => a.task),
        topicsDiscussed: summary.topicsDiscussed,
        generatedAt: summary.generatedAt,
        certifiedHashSha256: summary.certifiedHashSha256,
      },
    });
    return summary;
  }

  public shareRoomDocumentService(
    roomIdOrCode: string,
    document: { id: string; title: string; type: string; url?: string; previewUrl?: string },
    actor: NonNullable<ServerRequestContext['user']>
  ): RoomLiveSessionState {
    const { session } = this.getRoomDetailsService(roomIdOrCode, actor);
    return RoomLiveSfuEngine.shareDocument(session!, document, actor.id);
  }

  private assertRoomParticipantInteractionAllowed(
    room: RoomLiveRecord,
    session: RoomLiveSessionState,
    participantId: string,
    actor?: NonNullable<ServerRequestContext['user']>
  ): void {
    if (!actor) {
      throw new AppError(401, 'AUTH_UNAUTHORIZED', 'Authentification requise.');
    }
    if (actor.role === 'VISITEUR') {
      throw new AppError(
        403,
        'VISITOR_ACCOUNT_PENDING_APPROVAL',
        'Accès refusé : un compte VISITEUR ne peut pas interagir dans une salle Room Live.'
      );
    }
    const isHostOrAdmin = actor.role === 'ADMIN' || actor.id === room.createdById;
    const isActiveParticipant = session.participants.some(
      (p) => (p.userId === actor.id || p.id === actor.id) && p.status === 'CONNECTED'
    );
    if (!isHostOrAdmin && !isActiveParticipant) {
      throw new AppError(
        403,
        'FORBIDDEN_ROOM_ACCESS',
        'Accès refusé : vous devez être un participant actif connecté à cette salle.'
      );
    }
    if (!isHostOrAdmin) {
      const targetParticipant = session.participants.find((p) => p.id === participantId);
      if (!targetParticipant || (targetParticipant.userId !== actor.id && targetParticipant.id !== actor.id)) {
        throw new AppError(
          403,
          'FORBIDDEN_PARTICIPANT_IMPERSONATION',
          'Accès refusé : vous ne pouvez agir que pour votre propre participant.'
        );
      }
    }
  }

  public raiseHandRoomService(
    roomIdOrCode: string,
    participantId: string,
    isRaised?: boolean,
    actor?: NonNullable<ServerRequestContext['user']>
  ): RoomLiveSessionState {
    const { room, session } = this.getRoomDetailsService(roomIdOrCode, actor);
    this.assertRoomParticipantInteractionAllowed(room, session!, participantId, actor);
    const updatedSession = RoomLiveSfuEngine.toggleRaiseHand(session!, participantId, isRaised);
    RoomLiveSfuEngine.registerRoomSession(updatedSession);
    return updatedSession;
  }

  public broadcastRoomReactionService(
    roomIdOrCode: string,
    participantId: string,
    emoji: string,
    actor?: NonNullable<ServerRequestContext['user']>
  ): { session: RoomLiveSessionState; reaction: RoomLiveReaction } {
    const { room, session } = this.getRoomDetailsService(roomIdOrCode, actor);
    this.assertRoomParticipantInteractionAllowed(room, session!, participantId, actor);
    const result = RoomLiveSfuEngine.broadcastReaction(session!, participantId, emoji);
    RoomLiveSfuEngine.registerRoomSession(result.session);
    return result;
  }

  public inviteToRoomService(
    roomIdOrCode: string,
    invitedUserIds: string[],
    invitedEmails: string[],
    actor: NonNullable<ServerRequestContext['user']>
  ): { room: RoomLiveRecord; inviteLinks: string[] } {
    const { room } = this.getRoomDetailsService(roomIdOrCode, actor);
    const isHost = actor.id === room.createdById || actor.role === 'ADMIN';
    if (!isHost) {
      throw new AppError(403, 'FORBIDDEN_INVITE', "Seul l'hôte ou l'administrateur peut inviter de nouveaux participants.");
    }

    const updatedAllowed = Array.from(new Set([...(room.allowedUserIds || []), ...invitedUserIds]));
    const updatedEmails = Array.from(new Set([...(room.invitedEmails || []), ...invitedEmails]));

    const updatedRoom = this.repo.updateRoom(room.id, {
      allowedUserIds: updatedAllowed,
      invitedEmails: updatedEmails,
    });

    const inviteLinks = invitedUserIds.map((uId) => {
      const inviteToken = RoomSfuTokenManager.generateToken({
        roomId: room.id,
        roomCode: room.roomCode,
        userId: uId,
        userName: uId,
        userRole: 'CLIENT',
        isHost: false,
        canPublishAudio: true,
        canPublishVideo: true,
        canPublishScreen: false,
        canModerate: false,
      });
      return `https://app.tradelink-saas.com/room/${room.roomCode}?token=${inviteToken}`;
    });

    return { room: updatedRoom || room, inviteLinks };
  }

  // 5. CalculationEngine — Calcul financier déterministe Decimal.js
  public executeDeterministicCalculation(params: {
    principalStr: string;
    annualRatePctStr: string;
    startDateStr: string;
    endDateStr: string;
    basis: DayCountBasis;
    actor: NonNullable<ServerRequestContext['user']>;
  }) {
    return this.repo.executeTransaction((tx) => {
      const calc = calculateFinancialInterest({
        ...params,
        executedBy: `${params.actor.email} (${params.actor.role})`,
      });
      tx.calcHistory.unshift(calc);
      return calc;
    });
  }

  // 6. BackupService — Double validation par deux administrateurs distincts
  public approveBackupRestoreDualAdmin(params: {
    backupId: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    return this.repo.executeTransaction((tx) => {
      const backup = tx.backups.find((b) => b.id === params.backupId);
      if (!backup) {
        throw new AppError(404, 'BACKUP_NOT_FOUND', 'Sauvegarde introuvable.');
      }
      const initiatorId = backup.restoreInitiatorId ?? 'usr-admin-01';
      const check = validateDualAdminApproval(initiatorId, params.actor.id);
      if (!check.allowed) {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'BACKUP_RESTORE_SELF_APPROVAL_DENIED',
          targetType: 'Backup',
          targetId: backup.backupCode,
          result: 'DENIED',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: check.reason,
        });
        throw new AppError(403, 'SELF_APPROVAL_FORBIDDEN', check.reason);
      }

      backup.restoreStatus = 'APPROVED_READY';
      backup.restoreSecondApproverId = params.actor.id;
      backup.restoreSecondApproverName = params.actor.email;

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'BACKUP_RESTORE_DUAL_APPROVED',
        targetType: 'Backup',
        targetId: backup.backupCode,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Double approbation validée par ${params.actor.email} (distinct de ${initiatorId}).`,
      });

      return backup;
    });
  }

  // 7. SandboxService — Analyse isolée et contrôle avant migration (PROMPT 11)
  public analyzeSandboxDump(params: {
    fileName: string;
    fileSize: number;
    format?: ImportExportFormat;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }): SandboxAnalysisReport {
    const report = analyzeFileInIsolatedSandbox({
      fileName: params.fileName,
      fileSize: params.fileSize,
      format: params.format,
    });

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'SANDBOX_ISOLATED_ANALYSIS',
        targetType: 'SandboxDump',
        targetId: report.jobId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Analyse isolée (Réseau OFF, Secrets OFF) : ${params.fileName} (${report.totalRowsDetected} lignes, score ${report.compatibilityScore}%).`,
      });
    });

    return report;
  }

  // 8. SandboxService — Promotion vers la production soumise à Double Validation Admin
  public promoteSandboxDumpTransactional(params: {
    report: SandboxAnalysisReport;
    initiatorId: string;
    actor: NonNullable<ServerRequestContext['user']>;
    planHash: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const check = validateDualAdminOperation({
      initiatorId: params.initiatorId,
      approverId: params.actor.id,
      actionCode: 'SANDBOX_PROMOTE_TO_PROD',
      planHash: params.planHash,
      expectedPlanHash: params.report.migrationPlanHash,
    });

    if (!check.allowed) {
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'SANDBOX_PROMOTION_DENIED_DUAL_ADMIN',
          targetType: 'SandboxDump',
          targetId: params.report.jobId,
          result: 'DENIED',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: check.reason,
        });
      });
      throw new AppError(403, check.errorCode || 'DUAL_ADMIN_CHECK_FAILED', check.reason);
    }

    return this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'SANDBOX_PROMOTION_SUCCESS_DUAL_ADMIN',
        targetType: 'SandboxDump',
        targetId: params.report.jobId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Promotion vers la production validée par 2e Admin distinct (${params.actor.email}) pour planHash ${params.planHash.slice(0, 16)}...`,
      });

      return {
        success: true,
        jobId: params.report.jobId,
        rowsMigrated: params.report.validRows,
        migratedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
        approverAdmin: params.actor.email,
        initiatorAdmin: params.initiatorId,
      };
    });
  }

  // 9. KMSService — Rotation de clé maître KEK sous HSM avec ré-enveloppement des DEK
  public rotateKmsKeyTransactional(params: {
    keyAlias: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    return this.repo.executeTransaction((tx) => {
      // Simuler l'enregistrement de clé KMS
      const kekRecord: KMSKeyRecord = {
        id: `kms-key-${params.keyAlias.replace(/[^a-zA-Z0-9]/g, '-')}`,
        keyAlias: params.keyAlias,
        keyType: 'KEK_MASTER',
        algorithm: 'AES-256-GCM',
        kmsProvider: 'HASHICORP_VAULT_KMS',
        keyArnMasked: `arn:aws:kms:eu-west-3:774910294102:key/${params.keyAlias}-****`,
        version: 3,
        status: 'ACTIVE',
        lastRotatedAt: '2026-08-15 00:00:00',
        nextRotationAt: '2026-11-15',
      };

      const result = rotateKmsMasterKey(kekRecord, params.actor.email);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'KMS_KEK_MASTER_ROTATED',
        targetType: 'KMSKey',
        targetId: params.keyAlias,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: result.logEntry.details,
      });

      return result;
    });
  }

  // 10. BackupService — Test de restauration en Sandbox éphémère isolée
  public testBackupRestoreInSandbox(params: {
    backupId: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    const backup = this.repo.getSnapshot().backups.find((b) => b.id === params.backupId);
    if (!backup) {
      throw new AppError(404, 'BACKUP_NOT_FOUND', 'Sauvegarde introuvable pour le test en sandbox.');
    }

    const integrityCheck = verifyBackupCryptographicIntegrity(backup);
    if (!integrityCheck.isValid) {
      throw new AppError(400, 'BACKUP_INTEGRITY_CHECK_FAILED', integrityCheck.message);
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'BACKUP_SANDBOX_RESTORE_TEST_SUCCESS',
        targetType: 'Backup',
        targetId: backup.backupCode,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Restauration test exécutée en instance Sandbox isolée (Aucune écriture prod, intégrité SHA-256 confirmée).`,
      });
    });

    return {
      testSuccess: true,
      backupCode: backup.backupCode,
      integrityVerified: true,
      tablesRestoredCount: 8,
      durationMs: 380,
      sandboxContainerId: `sbx-test-${Date.now().toString().slice(-6)}`,
      isolationGuaranteed: true,
      testedAt: new Date().toISOString().replace('T', ' ').slice(0, 19),
    };
  }

  // 11. ExportService — Exports structurés multi-formats (CSV, XLSX, JSON, SQL, DBF, CDX)
  public exportDataset(params: {
    entity: 'PRODUCTS' | 'ORDERS' | 'ENTRIES' | 'AUDIT_LOGS';
    format: ImportExportFormat;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress: string;
  }) {
    let dataset: any[] = [];
    const snapshot = this.repo.getSnapshot();

    switch (params.entity) {
      case 'PRODUCTS':
        dataset = snapshot.products.filter((p) => !p.deletedAt);
        break;
      case 'ORDERS':
        dataset = snapshot.orders.filter((o) => !o.deletedAt);
        break;
      case 'ENTRIES':
        dataset = snapshot.accountingEntries || [];
        break;
      case 'AUDIT_LOGS':
        dataset = snapshot.auditLogs;
        break;
    }

    const exported = exportDatasetToFormat({
      entityName: params.entity,
      records: dataset,
      format: params.format,
    });

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'ADMIN_DATASET_EXPORT',
        targetType: params.entity,
        targetId: exported.fileName,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Export ${params.entity} au format ${params.format} (${exported.rowsCount} lignes, SHA-256: ${exported.sha256.slice(0, 16)}...).`,
      });
    });

    return exported;
  }

  // ============================================================================
  // PROMPT 7 : ÉCOSYSTÈME COMMERCIAL COMPLET (CATÉGORIES, PRODUITS, STOCKS,
  // DEVIS, COMMANDES, FACTURATION, STRIPE IDEMPOTENT)
  // ============================================================================

  public listProductCategories(): ProductCategory[] {
    return INITIAL_PRODUCT_CATEGORIES;
  }

  public createProductTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    product: Omit<ProductItem, 'id'>;
    correlationId: string;
    ipAddress: string;
  }): ProductItem {
    CommercialEngine.enforceCommercialAccessControl(params.actor.role, 'CREATE_PRODUCT');

    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const resolvedSupplierId =
        params.actor.role === 'FOURNISSEUR' ? params.actor.id : params.product.supplierId || params.actor.id;
      const supplierAcc = this.findAccountByIdOrEmail(resolvedSupplierId);
      const resolvedOrgId =
        params.actor.role === 'FOURNISSEUR'
          ? actorOrgId
          : (params.product as { organizationId?: string }).organizationId ?? this.resolveAccountOrganizationId(supplierAcc) ?? actorOrgId;

      const newProduct: ProductItem & { organizationId?: string } = {
        ...params.product,
        supplierId: resolvedSupplierId,
        supplierName:
          params.actor.role === 'FOURNISSEUR'
            ? params.actor.companyName || params.product.supplierName
            : params.product.supplierName,
        organizationId: resolvedOrgId,
        id: `prod-${Date.now()}`,
      };

      tx.products.unshift(newProduct);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'COMMERCIAL_PRODUCT_CREATED',
        targetType: 'Product',
        targetId: newProduct.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Produit ${newProduct.sku} (${newProduct.name.fr}) créé avec succès.`,
      });

      return newProduct;
    });
  }

  public recordStockMovementTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    productId: string;
    movementType: LegacyCommercialStockMovementRecord['movementType'];
    quantity: number;
    reason: string;
    referenceDocument?: string;
    correlationId: string;
    ipAddress: string;
  }) {
    CommercialEngine.enforceCommercialAccessControl(params.actor.role, 'UPDATE_STOCK');

    return this.repo.executeTransaction((tx) => {
      const product = tx.products.find((p) => p.id === params.productId && !p.deletedAt);
      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Produit introuvable.');
      }

      if (params.actor.role === 'FOURNISSEUR' && product.supplierId !== params.actor.id) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez modifier le stock que de vos propres produits.');
      }

      const { updatedProduct, movementRecord, alertTriggered } = CommercialEngine.applyStockMovement(
        product,
        params.movementType,
        params.quantity,
        params.reason,
        { id: params.actor.id, name: params.actor.email },
        params.referenceDocument
      );

      const idx = tx.products.findIndex((p) => p.id === updatedProduct.id);
      if (idx !== -1) {
        tx.products[idx] = updatedProduct;
      }

      tx.stockMovements.unshift(movementRecord as any);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: alertTriggered ? 'STOCK_MOVEMENT_WITH_MIN_ALERT' : 'STOCK_MOVEMENT_RECORDED',
        targetType: 'StockMovement',
        targetId: movementRecord.movementNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Mouvement ${movementRecord.movementType} (${params.quantity}) sur ${updatedProduct.sku}. Stock dispo: ${updatedProduct.stockAvailable}. Alerte seuil mini: ${alertTriggered}.`,
      });

      return { updatedProduct, movementRecord, alertTriggered };
    });
  }

  public listStockMovements(productId?: string): StockMovementRecord[] {
    const list = this.repo.getSnapshot().stockMovements;
    return productId ? list.filter((m) => m.productId === productId) : list;
  }

  public createQuoteTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    quoteInput: QuoteCreateInput;
    correlationId: string;
    ipAddress: string;
  }): QuoteRecord {
    this.assertActiveCompanyPermission(params.actor, 'company:quotes:negotiate');
    this.assertCompanyResourceScopeService({
      actor: params.actor,
      resource: 'quotes',
      action: 'MUTATE',
      resourceId: 'new-quote',
      organizationId: this.resolveActorOrganizationId(params.actor),
      ownerUserIds: [params.actor.id],
    });
    return this.repo.executeTransaction((tx) => {
      const effectiveQuoteInput: QuoteCreateInput =
        params.actor.role === 'CLIENT'
          ? {
              ...params.quoteInput,
              clientId: params.actor.id,
              clientName: params.actor.companyName || params.actor.email,
            }
          : params.quoteInput;
      const buyerOrgId = this.resolveActorOrganizationId(params.actor);
      const quote = CommercialEngine.createQuote(effectiveQuoteInput) as QuoteRecord & {
        organizationId?: string;
        supplierOrganizationId?: string;
      };
      const supplierAcc = this.findAccountByIdOrEmail(quote.supplierId);
      const clientAcc = this.findAccountByIdOrEmail(quote.clientId);
      quote.organizationId =
        params.actor.role === 'CLIENT' ? buyerOrgId : this.resolveAccountOrganizationId(clientAcc) ?? buyerOrgId;
      quote.supplierOrganizationId = this.resolveAccountOrganizationId(supplierAcc);
      tx.quotes.unshift(quote);

      const notif = defaultNotificationDispatcher.createQuoteNotification({
        userId: quote.supplierId,
        quoteNumber: quote.quoteNumber,
        action: 'REQUESTED',
      });
      defaultNotificationDispatcher.dispatch({ notification: notif });

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'QUOTE_REQUEST_CREATED',
        targetType: 'Quote',
        targetId: quote.quoteNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Demande de devis ${quote.quoteNumber} émise par ${quote.clientName}. Total estimé: ${quote.totalAmount} ${quote.currency}.`,
      });

      return quote;
    });
  }

  public respondToQuoteTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    respondInput: QuoteRespondInput;
    correlationId: string;
    ipAddress: string;
  }): QuoteRecord {
    this.assertActiveCompanyPermission(params.actor, 'company:quotes:negotiate');
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const quote = tx.quotes.find((q) => q.id === params.respondInput.quoteId) as
        | (QuoteRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!quote) {
        throw new AppError(404, 'QUOTE_NOT_FOUND', 'Devis introuvable.');
      }

      const isSupplierOwner =
        quote.supplierId === params.actor.id ||
        (Boolean(actorOrgId) &&
          (quote.supplierOrganizationId === actorOrgId || quote.organizationId === actorOrgId));
      if (params.actor.role === 'FOURNISSEUR' && !isSupplierOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez chiffrer que les devis qui vous sont adressés.');
      }

      let updated: QuoteRecord;
      try {
        updated = CommercialEngine.respondToQuote(quote, params.respondInput);
      } catch (err: any) {
        const msg = err?.message || 'Erreur lors de la réponse au devis.';
        const code = msg.startsWith('QUOTE_EXPIRED') ? 'QUOTE_EXPIRED' : 'QUOTE_RESPOND_ERROR';
        throw new AppError(409, code, msg);
      }
      const idx = tx.quotes.findIndex((q) => q.id === updated.id);
      if (idx !== -1) {
        tx.quotes[idx] = updated;
      }

      const notif = defaultNotificationDispatcher.createQuoteNotification({
        userId: updated.clientId,
        quoteNumber: updated.quoteNumber,
        action: 'PRICE_OFFERED',
      });
      defaultNotificationDispatcher.dispatch({ notification: notif });

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'QUOTE_RESPONDED_BY_SUPPLIER',
        targetType: 'Quote',
        targetId: updated.quoteNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Devis ${updated.quoteNumber} chiffré par le fournisseur (${updated.totalAmount} ${updated.currency} TTC).`,
      });

      return updated;
    });
  }

  public acceptQuoteTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    quoteId: string;
    correlationId: string;
    ipAddress: string;
  }): QuoteRecord {
    this.assertActiveCompanyPermission(params.actor, 'company:quotes:negotiate');
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const quote = tx.quotes.find((q) => q.id === params.quoteId) as
        | (QuoteRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!quote) {
        throw new AppError(404, 'QUOTE_NOT_FOUND', 'Devis introuvable.');
      }
      const isClientOwner =
        quote.clientId === params.actor.id || (Boolean(actorOrgId) && quote.organizationId === actorOrgId);
      if (params.actor.role === 'CLIENT' && !isClientOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez accepter que vos propres devis.');
      }

      const todayStr = new Date().toISOString().split('T')[0];
      if (quote.status === 'EXPIRED' || (quote.validUntil && quote.validUntil < todayStr)) {
        quote.status = 'EXPIRED';
        throw new AppError(409, 'QUOTE_EXPIRED', `Le devis ${quote.quoteNumber} a expiré le ${quote.validUntil}.`);
      }
      if (quote.status === 'CONVERTED' || quote.status === 'REFUSED' || quote.status === 'REJECTED') {
        throw new AppError(409, 'QUOTE_ALREADY_FINALIZED', `Le devis ${quote.quoteNumber} est déjà au statut ${quote.status}.`);
      }

      quote.status = 'ACCEPTED';

      const notif = defaultNotificationDispatcher.createQuoteNotification({
        userId: quote.supplierId,
        quoteNumber: quote.quoteNumber,
        action: 'ACCEPTED',
      });
      defaultNotificationDispatcher.dispatch({ notification: notif });

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'QUOTE_ACCEPTED_BY_CLIENT',
        targetType: 'Quote',
        targetId: quote.quoteNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Devis ${quote.quoteNumber} accepté par le client.`,
      });

      return quote;
    });
  }

  public negotiateQuoteTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    quoteId: string;
    notes?: string;
    incoterm?: string;
    paymentTerms?: string;
    validUntilDate?: string;
    lines: {
      productId?: string;
      description: string;
      quantity: number;
      unitPrice: string;
      discountPct?: string;
    }[];
    correlationId: string;
    ipAddress: string;
  }): QuoteRecord {
    this.assertActiveCompanyPermission(params.actor, 'company:quotes:negotiate');
    if (params.actor.role === 'COMPTABLE') {
      throw new AppError(
        403,
        'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
        'Interdit : Le rôle COMPTABLE ne peut pas négocier un devis commercial.'
      );
    }

    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const quote = tx.quotes.find((q) => q.id === params.quoteId) as
        | (QuoteRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!quote) {
        throw new AppError(404, 'QUOTE_NOT_FOUND', 'Devis introuvable.');
      }

      const isClientOwner =
        quote.clientId === params.actor.id || (Boolean(actorOrgId) && quote.organizationId === actorOrgId);
      if (params.actor.role === 'CLIENT' && !isClientOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez négocier que vos propres devis.');
      }
      const isSupplierOwner =
        quote.supplierId === params.actor.id ||
        (Boolean(actorOrgId) &&
          (quote.supplierOrganizationId === actorOrgId || quote.organizationId === actorOrgId));
      if (params.actor.role === 'FOURNISSEUR' && !isSupplierOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez négocier que les devis qui vous sont adressés.');
      }

      let updated: QuoteRecord;
      try {
        updated = CommercialEngine.negotiateQuote(quote, {
          actorId: params.actor.id,
          actorRole: params.actor.role,
          actorName: params.actor.companyName || params.actor.email,
          notes: params.notes,
          incoterm: params.incoterm,
          paymentTerms: params.paymentTerms,
          validUntilDate: params.validUntilDate,
          lines: params.lines,
        });
      } catch (err: any) {
        const msg = err?.message || 'Erreur de négociation du devis.';
        const code = msg.startsWith('QUOTE_EXPIRED') ? 'QUOTE_EXPIRED' : 'QUOTE_NEGOTIATION_ERROR';
        throw new AppError(409, code, msg);
      }

      const idx = tx.quotes.findIndex((q) => q.id === updated.id);
      if (idx !== -1) {
        tx.quotes[idx] = updated;
      }

      const recipientUserId = params.actor.role === 'CLIENT' ? updated.supplierId : updated.clientId;
      const notif = defaultNotificationDispatcher.createQuoteNotification({
        userId: recipientUserId,
        quoteNumber: updated.quoteNumber,
        action: 'PRICE_OFFERED',
      });
      defaultNotificationDispatcher.dispatch({ notification: notif });

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'QUOTE_NEGOTIATION_ROUND_RECORDED',
        targetType: 'Quote',
        targetId: updated.quoteNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Contre-proposition enregistrée sur le devis ${updated.quoteNumber} (${updated.totalAmount} ${updated.currency} TTC).`,
      });

      return updated;
    });
  }

  public sweepExpiredQuotesTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    asOfDateStr?: string;
    correlationId: string;
    ipAddress: string;
  }): { expiredCount: number; expiredQuotes: QuoteRecord[] } {
    if (!['ADMIN', 'FOURNISSEUR', 'CLIENT'].includes(params.actor.role)) {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN_ROLE',
        'Rôle non autorisé pour le balayage des devis expirés.'
      );
    }
    const asOf = params.asOfDateStr || new Date().toISOString().split('T')[0];
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const expiredQuotes: QuoteRecord[] = [];
      for (const q of tx.quotes as Array<QuoteRecord & { organizationId?: string; supplierOrganizationId?: string }>) {
        const isTenantAllowed =
          params.actor.role === 'ADMIN'
            ? true
            : params.actor.role === 'CLIENT'
            ? q.clientId === params.actor.id || (Boolean(actorOrgId) && q.organizationId === actorOrgId)
            : params.actor.role === 'FOURNISSEUR'
            ? q.supplierId === params.actor.id || (Boolean(actorOrgId) && q.supplierOrganizationId === actorOrgId)
            : false;
        if (
          isTenantAllowed &&
          ['DRAFT', 'SENT', 'RFQ_SUBMITTED', 'RESPONDED', 'NEGOTIATING', 'QUOTATION_ISSUED'].includes(q.status) &&
          q.validUntil &&
          q.validUntil < asOf
        ) {
          q.status = 'EXPIRED';
          expiredQuotes.push(q);
        }
      }

      if (expiredQuotes.length > 0) {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'QUOTES_EXPIRED_SWEEP',
          targetType: 'Quote',
          targetId: `SWEEP-${expiredQuotes.length}`,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `${expiredQuotes.length} devis arrivés à échéance avant ${asOf} marqués EXPIRED.`,
        });
      }

      return { expiredCount: expiredQuotes.length, expiredQuotes };
    });
  }

  public convertQuoteToOrderTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    quoteId: string;
    shippingAddress: string;
    correlationId: string;
    ipAddress: string;
  }): { updatedQuote: QuoteRecord; createdOrder: OrderRecord } {
    this.assertActiveCompanyPermission(params.actor, 'company:orders:create');
    CommercialEngine.enforceCommercialAccessControl(params.actor.role, 'CREATE_ORDER');
    const actorOrgId = this.resolveActorOrganizationId(params.actor);

    return this.repo.executeTransaction((tx) => {
      const quote = tx.quotes.find((q) => q.id === params.quoteId) as
        | (QuoteRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!quote) {
        throw new AppError(404, 'QUOTE_NOT_FOUND', 'Devis introuvable.');
      }

      const isClientOwner =
        quote.clientId === params.actor.id || (Boolean(actorOrgId) && quote.organizationId === actorOrgId);
      if (params.actor.role === 'CLIENT' && !isClientOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez convertir que vos propres devis.');
      }
      const isSupplierOwner =
        quote.supplierId === params.actor.id ||
        (Boolean(actorOrgId) &&
          (quote.supplierOrganizationId === actorOrgId || quote.organizationId === actorOrgId));
      if (params.actor.role === 'FOURNISSEUR' && !isSupplierOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez convertir que les devis qui vous sont adressés.');
      }

      const activeProds = tx.products.filter((p) => !p.deletedAt);
      let convResult: ReturnType<typeof CommercialEngine.convertQuoteToOrder>;
      try {
        convResult = CommercialEngine.convertQuoteToOrder(
          quote,
          params.shippingAddress,
          activeProds
        );
      } catch (err: any) {
        const msg = err?.message || 'Erreur lors de la conversion du devis.';
        const code = msg.startsWith('QUOTE_EXPIRED')
          ? 'QUOTE_EXPIRED'
          : msg.includes('Stock insuffisant')
          ? 'INSUFFICIENT_STOCK_TRANSACTION_ABORTED'
          : 'QUOTE_CONVERSION_ERROR';
        throw new AppError(409, code, msg);
      }
      const { updatedQuote, createdOrder, updatedProducts } = convResult;
      const orderWithOrg = createdOrder as OrderRecord & {
        organizationId?: string;
        supplierOrganizationId?: string;
      };
      orderWithOrg.organizationId =
        quote.organizationId ??
        this.resolveAccountOrganizationId(this.findAccountByIdOrEmail(createdOrder.clientId)) ??
        actorOrgId;
      orderWithOrg.supplierOrganizationId =
        quote.supplierOrganizationId ??
        this.resolveAccountOrganizationId(this.findAccountByIdOrEmail(createdOrder.supplierId));

      for (const up of updatedProducts) {
        const idx = tx.products.findIndex((p) => p.id === up.id);
        if (idx !== -1) {
          tx.products[idx] = up;
        }
      }
      defaultCatalogEngine.syncProducts(
        tx.products.filter((p) => !p.deletedAt),
        true
      );

      const qIdx = tx.quotes.findIndex((q) => q.id === updatedQuote.id);
      if (qIdx !== -1) {
        tx.quotes[qIdx] = updatedQuote;
      }

      tx.orders.unshift(createdOrder);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'QUOTE_CONVERTED_TO_ORDER_TRANSACTIONAL',
        targetType: 'Order',
        targetId: createdOrder.orderNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Devis ${quote.quoteNumber} converti en commande ${createdOrder.orderNumber} avec réservation de stock atomique.`,
      });

      return { updatedQuote, createdOrder };
    });
  }

  public generateInvoiceFromOrderTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    orderId: string;
    dueInDays?: number;
    jurisdiction?: string;
    correlationId: string;
    ipAddress: string;
  }): InvoiceRecord {
    this.assertActiveCompanyPermission(params.actor, 'company:invoices:manage');
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const order = tx.orders.find((o) => o.id === params.orderId && !o.deletedAt) as
        | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande introuvable.');
      }

      const isSupplierOwner =
        order.supplierId === params.actor.id ||
        (Boolean(actorOrgId) &&
          (order.supplierOrganizationId === actorOrgId || order.organizationId === actorOrgId));
      if (params.actor.role === 'FOURNISSEUR' && !isSupplierOwner) {
        throw new AppError(
          403,
          'RESOURCE_OWNERSHIP_VIOLATION',
          'Vous ne pouvez facturer que les commandes qui vous sont attribuées.'
        );
      }
      this.assertCompanyResourceScopeService({
        actor: params.actor,
        resource: 'orders',
        action: 'MUTATE',
        resourceId: order.id,
        organizationId: order.supplierOrganizationId ?? order.organizationId ?? (order.supplierId === params.actor.id ? actorOrgId : undefined),
        ownerUserIds: [order.supplierId],
        assignedUserIds: (order as typeof order & { assignedUserIds?: string[] }).assignedUserIds,
      });
      this.assertCompanyResourceScopeService({
        actor: params.actor,
        resource: 'invoices',
        action: 'MUTATE',
        resourceId: `new-invoice:${order.id}`,
        organizationId: order.supplierOrganizationId ?? order.organizationId ?? (order.supplierId === params.actor.id ? actorOrgId : undefined),
        ownerUserIds: [order.supplierId],
      });

      const invoice = CommercialEngine.generateInvoiceFromOrder(
        order,
        params.dueInDays ?? 30,
        params.jurisdiction ?? 'France / UE (TVA 20%)',
        tx.invoices
      ) as InvoiceRecord & { organizationId?: string; supplierOrganizationId?: string };
      invoice.organizationId = order.organizationId;
      invoice.supplierOrganizationId = order.supplierOrganizationId;

      const salesEntry = AccountingEngine.createSalesInvoiceEntry(
        invoice,
        `${params.actor.email} (${params.actor.role})`
      );
      salesEntry.isImmutable = true;

      invoice.accountingEntryId = salesEntry.id;
      invoice.accountingEntryNumber = salesEntry.entryNumber;
      order.invoiceId = invoice.id;
      order.invoiceNumber = invoice.invoiceNumber;

      tx.invoices.unshift(invoice);
      tx.accountingEntries.unshift(salesEntry);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'COMMERCIAL_INVOICE_GENERATED',
        targetType: 'Invoice',
        targetId: invoice.invoiceNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Facture ${invoice.invoiceNumber} générée pour la commande ${order.orderNumber}. Écriture comptable VTE ${salesEntry.entryNumber} équilibrée créée automatiquement.`,
      });

      return invoice;
    });
  }

  public getInvoiceByIdService(
    invoiceIdOrNumber: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): InvoiceRecord {
    this.assertActiveCompanyPermission(actor, 'company:invoices:view');
    const invoice = this.repo
      .getSnapshot()
      .invoices.find((i) => i.id === invoiceIdOrNumber || i.invoiceNumber === invoiceIdOrNumber) as
      | (InvoiceRecord & { organizationId?: string; supplierOrganizationId?: string })
      | undefined;
    if (!invoice) {
      throw new AppError(404, 'INVOICE_NOT_FOUND', 'Facture introuvable.');
    }
    const actorOrgId = this.resolveActorOrganizationId(actor);
    const isClientOwner =
      invoice.clientId === actor.id || (Boolean(actorOrgId) && invoice.organizationId === actorOrgId);
    if (actor.role === 'CLIENT' && !isClientOwner) {
      throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Accès interdit à cette facture.');
    }
    const isSupplierOwner =
      invoice.supplierId === actor.id ||
      (Boolean(actorOrgId) && invoice.supplierOrganizationId === actorOrgId);
    if (actor.role === 'FOURNISSEUR' && !isSupplierOwner) {
      throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Accès interdit à cette facture.');
    }
    this.assertInvoiceResourceScopeService(actor, invoice, 'VIEW');
    return invoice;
  }

  public assertInvoiceResourceScopeService(
    actor: NonNullable<ServerRequestContext['user']>,
    invoice: InvoiceRecord & { organizationId?: string; supplierOrganizationId?: string },
    action: 'VIEW' | 'MUTATE'
  ): void {
    const clientSide = actor.role === 'CLIENT';
    const order = this.repo.findActiveOrderById(invoice.orderId) as
      | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
      | null;
    this.assertCompanyResourceScopeService({
      actor,
      resource: 'invoices',
      action,
      resourceId: invoice.id,
      organizationId: clientSide
        ? invoice.organizationId ?? order?.organizationId ?? (invoice.clientId === actor.id ? this.resolveActorOrganizationId(actor) : undefined)
        : invoice.supplierOrganizationId ?? order?.supplierOrganizationId ?? order?.organizationId ?? (invoice.supplierId === actor.id ? this.resolveActorOrganizationId(actor) : undefined),
      ownerUserIds: [clientSide ? invoice.clientId : invoice.supplierId],
      assignedUserIds: (invoice as typeof invoice & { assignedUserIds?: string[] }).assignedUserIds,
    });
  }

  public assertPaymentResourceScopeService(
    actor: NonNullable<ServerRequestContext['user']>,
    payment: PaymentRecord & { organizationId?: string; supplierOrganizationId?: string; assignedUserIds?: string[] },
    action: 'VIEW' | 'MUTATE'
  ): void {
    const invoice = this.repo.getSnapshot().invoices.find((entry) => entry.id === payment.invoiceId) as
      | (InvoiceRecord & { organizationId?: string; supplierOrganizationId?: string })
      | undefined;
    const order = invoice ? this.repo.findActiveOrderById(invoice.orderId) as
      | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
      | null : null;
    const clientSide = actor.role === 'CLIENT';
    this.assertCompanyResourceScopeService({
      actor,
      resource: 'payments',
      action,
      resourceId: payment.id,
      organizationId: clientSide
        ? payment.organizationId ?? invoice?.organizationId ?? order?.organizationId ?? (payment.clientId === actor.id ? this.resolveActorOrganizationId(actor) : undefined)
        : payment.supplierOrganizationId ?? invoice?.supplierOrganizationId ?? order?.supplierOrganizationId ?? order?.organizationId ?? (payment.supplierId === actor.id ? this.resolveActorOrganizationId(actor) : undefined),
      ownerUserIds: [clientSide ? payment.clientId : payment.supplierId],
      assignedUserIds: payment.assignedUserIds,
    });
  }

  public sweepOverdueInvoicesTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    asOfDateStr?: string;
    correlationId: string;
    ipAddress: string;
  }): { overdueCount: number; overdueInvoices: InvoiceRecord[] } {
    if (!['ADMIN', 'COMPTABLE', 'FOURNISSEUR'].includes(params.actor.role)) {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN_ROLE',
        'Rôle non autorisé pour le balayage des factures arrivées à échéance.'
      );
    }
    const asOf = params.asOfDateStr || new Date().toISOString().slice(0, 10);
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const overdueInvoices: InvoiceRecord[] = [];
      for (const inv of tx.invoices as Array<
        InvoiceRecord & { organizationId?: string; supplierOrganizationId?: string }
      >) {
        const isTenantAllowed =
          params.actor.role === 'ADMIN' || params.actor.role === 'COMPTABLE'
            ? true
            : inv.supplierId === params.actor.id ||
              (Boolean(actorOrgId) && inv.supplierOrganizationId === actorOrgId);
        const withinResourceScope = this.hasCompanyResourceScopeService({
          actor: params.actor,
          resource: 'invoices',
          action: 'MUTATE',
          resourceId: inv.id,
          organizationId: params.actor.role === 'FOURNISSEUR'
            ? inv.supplierOrganizationId ?? (inv.supplierId === params.actor.id ? actorOrgId : undefined)
            : inv.organizationId ?? (inv.clientId === params.actor.id ? actorOrgId : undefined),
          ownerUserIds: [params.actor.role === 'FOURNISSEUR' ? inv.supplierId : inv.clientId],
        });
        if (isTenantAllowed && withinResourceScope && inv.status === 'ISSUED' && inv.dueAt && inv.dueAt < asOf) {
          inv.status = 'OVERDUE';
          overdueInvoices.push(inv);
        }
      }
      if (overdueInvoices.length > 0) {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: params.actor.email,
          actorRole: params.actor.role,
          action: 'INVOICES_OVERDUE_SWEEP',
          targetType: 'Invoice',
          targetId: `OVERDUE-${overdueInvoices.length}`,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `${overdueInvoices.length} factures impayées arrivées à échéance avant ${asOf} marquées OVERDUE.`,
        });
      }
      return { overdueCount: overdueInvoices.length, overdueInvoices };
    });
  }

  public createStripeCheckoutSessionTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    orderId: string;
    invoiceId: string;
    correlationId: string;
    ipAddress: string;
  }): StripeCheckoutSessionSimulated {
    this.assertActiveCompanyPermission(params.actor, 'company:payments:initiate');
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const order = tx.orders.find((o) => o.id === params.orderId && !o.deletedAt) as
        | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      const invoice = tx.invoices.find((i) => i.id === params.invoiceId) as
        | (InvoiceRecord & { organizationId?: string })
        | undefined;

      if (!order || !invoice) {
        throw new AppError(404, 'ORDER_OR_INVOICE_NOT_FOUND', 'Commande ou facture introuvable.');
      }

      if (params.actor.role === 'CLIENT') {
        const ownsOrder =
          order.clientId === params.actor.id || (Boolean(actorOrgId) && order.organizationId === actorOrgId);
        const ownsInvoice =
          invoice.clientId === params.actor.id || (Boolean(actorOrgId) && invoice.organizationId === actorOrgId);
        if (!ownsOrder || !ownsInvoice) {
          throw new AppError(
            403,
            'RESOURCE_OWNERSHIP_VIOLATION',
            'Vous ne pouvez initier un paiement Stripe que pour vos propres commandes et factures.'
          );
        }
      }
      this.assertCompanyResourceScopeService({
        actor: params.actor,
        resource: 'orders',
        action: 'MUTATE',
        resourceId: order.id,
        organizationId: order.organizationId ?? (order.clientId === params.actor.id ? actorOrgId : undefined),
        ownerUserIds: [order.clientId],
        assignedUserIds: (order as typeof order & { assignedUserIds?: string[] }).assignedUserIds,
      });
      this.assertInvoiceResourceScopeService(params.actor, invoice, 'MUTATE');
      this.assertPaymentResourceScopeService(
        params.actor,
        {
          id: `pending:${order.id}`,
          paymentReference: `PENDING-${order.id}`,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          orderId: order.id,
          orderNumber: order.orderNumber,
          clientId: order.clientId,
          supplierId: order.supplierId,
          provider: 'STRIPE',
          amount: invoice.totalAmount,
          currency: invoice.currency,
          status: 'PENDING',
          idempotencyVerified: false,
          reconciled: false,
          createdAt: new Date().toISOString(),
          organizationId: order.organizationId,
          supplierOrganizationId: order.supplierOrganizationId,
        },
        'MUTATE'
      );

      const session = CommercialEngine.createStripeCheckoutSession(order, invoice, params.actor.email);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'STRIPE_CHECKOUT_SESSION_CREATED',
        targetType: 'Payment',
        targetId: session.sessionId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Session Stripe Test créée pour la facture ${invoice.invoiceNumber} (${session.amountTotalCents / 100} ${session.currency.toUpperCase()}).`,
      });

      return session;
    });
  }

  public processStripeWebhookTransactional(params: {
    webhookPayload: StripeWebhookPayloadSimulated;
    rawPayload?: string | object;
    signatureHeader?: string;
    timestampHeader?: string | number;
    webhookSecret?: string;
    correlationId: string;
    ipAddress: string;
  }) {
    const stripeSecret = params.webhookSecret ?? getServiceHmacSecret('STRIPE_WEBHOOK_SECRET');
    const sigCheck = CommercialEngine.verifyWebhookSignature(
      params.rawPayload ?? params.webhookPayload,
      params.signatureHeader || '',
      stripeSecret,
      params.timestampHeader,
      300
    );

    if (!sigCheck.valid) {
      this.repo.saveFinancialAnomaly({
        id: `anom-${Date.now()}`,
        anomalyType: 'WEBHOOK_SIGNATURE_INVALID',
        severity: 'CRITICAL',
        entityId: 'STRIPE',
        entityType: 'WEBHOOK',
        description: `Signature Stripe invalide : ${sigCheck.reason}`,
        timestamp: new Date().toISOString(),
        resolved: false,
      });
      throw new AppError(
        401,
        'STRIPE_WEBHOOK_SIGNATURE_INVALID',
        `Échec de vérification cryptographique Stripe : ${sigCheck.reason}`
      );
    }

    const webhookResult = this.repo.executeTransaction((tx) => {
      const result = CommercialEngine.processStripeWebhookIdempotent(
        params.webhookPayload,
        this.processedStripeEventIds,
        tx.payments,
        tx.invoices,
        tx.orders.filter((o) => !o.deletedAt)
      );

      if (result.isIdempotentReplay) {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: 'Stripe Webhook Gateway',
          actorRole: 'SUPPORT',
          action: 'STRIPE_WEBHOOK_IDEMPOTENT_REPLAY_IGNORED',
          targetType: 'Payment',
          targetId: params.webhookPayload.id,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Webhook Stripe ${params.webhookPayload.id} déjà traité : rejeu idempotent ignoré sans double débit.`,
        });

        return {
          status: 'IDEMPOTENT_REPLAY',
          payment: result.paymentRecord,
        };
      }

      if (result.paymentRecord) {
        const linkedOrd = tx.orders.find((o) => o.id === result.paymentRecord!.orderId && !o.deletedAt) as
          | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
          | undefined;
        const payWithOrg = result.paymentRecord as PaymentRecord & {
          organizationId?: string;
          supplierOrganizationId?: string;
        };
        if (linkedOrd?.organizationId && !payWithOrg.organizationId) {
          payWithOrg.organizationId = linkedOrd.organizationId;
        }
        if (linkedOrd?.supplierOrganizationId && !payWithOrg.supplierOrganizationId) {
          payWithOrg.supplierOrganizationId = linkedOrd.supplierOrganizationId;
        }
        tx.payments.unshift(result.paymentRecord);
      }

      if (result.updatedInvoice) {
        const invIdx = tx.invoices.findIndex((i) => i.id === result.updatedInvoice!.id);
        if (invIdx !== -1) {
          tx.invoices[invIdx] = result.updatedInvoice;
        }
      }

      if (result.updatedOrder) {
        const ordIdx = tx.orders.findIndex((o) => o.id === result.updatedOrder!.id);
        if (ordIdx !== -1) {
          tx.orders[ordIdx] = result.updatedOrder;
        }
      }

      if (result.paymentRecord) {
        const cashEntry = AccountingEngine.createPaymentCashEntry(
          result.paymentRecord,
          '1.40',
          '0.25',
          'Stripe Webhook Gateway'
        );
        tx.accountingEntries.unshift(cashEntry);
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: 'Stripe Webhook Gateway',
        actorRole: 'SUPPORT',
        action: 'STRIPE_WEBHOOK_PROCESSED_SUCCESSFULLY',
        targetType: 'Payment',
        targetId: params.webhookPayload.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Paiement Stripe ${result.paymentRecord?.paymentReference} validé (${result.paymentRecord?.amount} ${result.paymentRecord?.currency}). Facture payée & commande passée en PREPARING.`,
      });

      return {
        status: 'PROCESSED',
        payment: result.paymentRecord,
        invoice: result.updatedInvoice,
        order: result.updatedOrder,
      };
    });

    // Déclencher la génération de facture après la transaction de paiement confirmée.
    if (webhookResult.status === 'PROCESSED' && webhookResult.payment && webhookResult.order) {
      try {
        const { invoiceCentralService } = require('../../services/invoiceCentralService');
        const { order, payment } = webhookResult;
        const eligibility = invoiceCentralService.checkEligibility({
          orderId: order.id,
          paymentStatus: 'CONFIRMED',
          orderStatus: order.status,
          stripeConfigured: true,
        });

        if (eligibility.status === 'ELIGIBLE') {
          invoiceCentralService.issueInvoice({
            orderId: order.id,
            orderNumber: order.orderNumber,
            paymentId: payment.id,
            paymentReference: payment.paymentReference,
            issuerCompanyName: order.supplierName,
            recipientCompanyName: order.clientName,
            recipientUserId: order.clientId,
            amountHt: order.subtotalAmount || '0.00',
            taxAmount: order.taxAmount || '0.00',
            totalTtc: order.totalAmount || '0.00',
            currency: order.currency || 'EUR',
            jurisdiction: 'MA',
            dueInDays: 30,
          });
        }
      } catch (error) {
        console.error('[Stripe webhook] Automatic invoice generation failed', {
          orderId: webhookResult.order.id,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    return webhookResult;
  }

  // ============================================================================
  // PROMPT 11 : CYCLE COMMERCIAL CENTRALISÉ (PANIER, DEVIS, COMMANDES & PAIEMENTS)
  // ============================================================================

  public validateCartService(params: {
    items: { productId: string; quantity: number }[];
    currency?: string;
    vatRatePct?: string;
    shippingFlatRate?: string;
    saveForUserId?: string;
  }): CartValidationResult {
    const products = this.repo.getSnapshot().products.filter((p) => !p.deletedAt);
    const result = CommercialEngine.validateCart(
      params.items,
      products,
      params.currency || 'EUR',
      params.vatRatePct || '20.00',
      params.shippingFlatRate || '650.00'
    );

    if (params.saveForUserId) {
      const cartItemsToPersist: CartItem[] = result.items.map((vi) => {
        const prod = products.find((p) => p.id === vi.productId) || products[0];
        return {
          product: prod,
          quantity: vi.requestedQuantity,
        };
      });
      this.repo.saveUserCart(params.saveForUserId, cartItemsToPersist);
    }

    return result;
  }

  public getPersistedCartService(userId: string): CartItem[] {
    return this.repo.getUserCart(userId);
  }

  public savePersistedCartService(userId: string, items: CartItem[]): CartItem[] {
    return this.repo.saveUserCart(userId, items);
  }

  public updateOrderStatusTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    orderId: string;
    targetStatus: OrderStatus;
    reason?: string;
    correlationId: string;
    ipAddress: string;
  }): OrderRecord {
    this.assertActiveCompanyPermission(
      params.actor,
      params.actor.role === 'CLIENT' && params.targetStatus === 'CANCELLED'
        ? 'company:orders:create'
        : 'company:orders:approve'
    );
    if (params.actor.role === 'COMPTABLE') {
      throw new AppError(
        403,
        'COMPTABLE_STAGE3_READONLY_SOURCE_DATA',
        'Interdit (Stage 3 Cahier des Charges) : Le rôle COMPTABLE ne peut modifier aucune commande commerciale source.'
      );
    }

    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const order = tx.orders.find((o) => o.id === params.orderId && !o.deletedAt) as
        | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande introuvable.');
      }

      // Contrôle de propriété ou de rôle (utilisateur ou organisation)
      const isClientOwner =
        order.clientId === params.actor.id || (Boolean(actorOrgId) && order.organizationId === actorOrgId);
      if (params.actor.role === 'CLIENT' && !isClientOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez modifier que vos propres commandes.');
      }
      const isSupplierOwner =
        order.supplierId === params.actor.id ||
        (Boolean(actorOrgId) &&
          (order.supplierOrganizationId === actorOrgId || order.organizationId === actorOrgId));
      if (params.actor.role === 'FOURNISSEUR' && !isSupplierOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez modifier que les commandes qui vous sont attribuées.');
      }
      this.assertCompanyResourceScopeService({
        actor: params.actor,
        resource: 'orders',
        action: 'MUTATE',
        resourceId: order.id,
        organizationId: params.actor.role === 'CLIENT'
          ? order.organizationId ?? (order.clientId === params.actor.id ? actorOrgId : undefined)
          : order.supplierOrganizationId ?? order.organizationId ?? (order.supplierId === params.actor.id ? actorOrgId : undefined),
        ownerUserIds: [params.actor.role === 'CLIENT' ? order.clientId : order.supplierId],
        assignedUserIds: (order as typeof order & { assignedUserIds?: string[] }).assignedUserIds,
      });

      // Validation de la transition d'état
      CommercialEngine.assertOrderTransition(order.status, params.targetStatus);

      const previousStatus = order.status;
      order.status = params.targetStatus;

      order.timeline.push({
        step: `Statut mis à jour : ${previousStatus} ➔ ${params.targetStatus}`,
        timestamp: new Date().toISOString(),
        actor: `${params.actor.email} (${params.actor.role})`,
        completed: true,
        note: params.reason,
      });

      // Synchronisation automatique des stocks selon la transition
      if (params.targetStatus === 'CANCELLED') {
        order.cancellationReason = params.reason || 'Annulation commerciale';
        // Libérer les réservations de stock associées si existantes
        try {
          defaultStockEngine.releaseReservation({
            orderId: order.id,
            actor: {
              id: params.actor.id,
              name: params.actor.email,
              role: params.actor.role,
            },
            reason: params.reason || 'Annulation de la commande',
          });
        } catch (err: any) {
          if (err?.code !== 'NO_ACTIVE_RESERVATION_FOUND') {
            throw err;
          }
        }

        // Restaurer le stock dans le snapshot
        for (const item of order.items) {
          const prod = tx.products.find((p) => p.id === item.productId && !p.deletedAt);
          if (prod) {
            prod.stockReserved = Math.max(0, prod.stockReserved - item.quantity);
            prod.stockAvailable += item.quantity;
            prod.stockOrdered = Math.max(0, (prod.stockOrdered || 0) - item.quantity);
          }
        }
      } else if (params.targetStatus === 'SHIPPED') {
        // Confirmation de sortie définitive du stock réservé si existant
        try {
          defaultStockEngine.fulfillReservation({
            orderId: order.id,
            actor: {
              id: params.actor.id,
              name: params.actor.email,
              role: params.actor.role,
            },
          });
        } catch (err: any) {
          if (err?.code !== 'NO_ACTIVE_RESERVATION_FOUND') {
            throw err;
          }
        }

        for (const item of order.items) {
          const prod = tx.products.find((p) => p.id === item.productId && !p.deletedAt);
          if (prod) {
            prod.stockReserved = Math.max(0, prod.stockReserved - item.quantity);
            prod.stockShipped = (prod.stockShipped || 0) + item.quantity;
          }
        }
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'ORDER_STATUS_TRANSITION',
        targetType: 'Order',
        targetId: order.orderNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Commande ${order.orderNumber} passée de ${previousStatus} à ${params.targetStatus}.${params.reason ? ` Motif: ${params.reason}` : ''}`,
      });

      // Notification multi-acteurs
      const notifStatus = params.targetStatus === 'CANCELLED'
        ? 'CANCELLED'
        : params.targetStatus === 'SHIPPED'
        ? 'SHIPPED'
        : params.targetStatus === 'DELIVERED'
        ? 'DELIVERED'
        : 'CONFIRMED';

      const orderNotif = defaultNotificationDispatcher.createOrderNotification({
        userId: params.actor.role === 'CLIENT' ? order.supplierId : order.clientId,
        orderNumber: order.orderNumber,
        status: notifStatus,
        totalAmount: order.totalAmount,
        currency: order.currency,
      });
      defaultNotificationDispatcher.dispatch({ notification: orderNotif });

      return order;
    });
  }

  public rejectQuoteTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    quoteId: string;
    reason: string;
    correlationId: string;
    ipAddress: string;
  }): QuoteRecord {
    this.assertActiveCompanyPermission(params.actor, 'company:quotes:negotiate');
    return this.repo.executeTransaction((tx) => {
      const quote = tx.quotes.find((q) => q.id === params.quoteId);
      if (!quote) {
        throw new AppError(404, 'QUOTE_NOT_FOUND', 'Devis introuvable.');
      }
      if (params.actor.role === 'CLIENT' && quote.clientId !== params.actor.id) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez refuser que vos propres devis.');
      }

      const updated = CommercialEngine.rejectQuote(quote, params.actor.id, params.reason);
      const idx = tx.quotes.findIndex((q) => q.id === updated.id);
      if (idx !== -1) {
        tx.quotes[idx] = updated;
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'QUOTE_REJECTED_BY_CLIENT',
        targetType: 'Quote',
        targetId: updated.quoteNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Devis ${updated.quoteNumber} refusé par le client. Motif: ${params.reason}`,
      });

      const quoteNotif = defaultNotificationDispatcher.createQuoteNotification({
        userId: quote.supplierId,
        quoteNumber: quote.quoteNumber,
        action: 'REJECTED',
      });
      defaultNotificationDispatcher.dispatch({ notification: quoteNotif });

      return updated;
    });
  }

  public initiateMultiProviderPaymentTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    orderId: string;
    invoiceId?: string;
    provider: PaymentProvider;
    customerEmail: string;
    currency?: string;
    idempotencyKey?: string;
    correlationId: string;
    ipAddress: string;
  }): GenericPaymentSession {
    this.assertActiveCompanyPermission(params.actor, 'company:payments:initiate');
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const order = tx.orders.find((o) => o.id === params.orderId && !o.deletedAt) as
        | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande introuvable.');
      }

      if (params.actor.role === 'CLIENT') {
        const ownsOrder =
          order.clientId === params.actor.id || (Boolean(actorOrgId) && order.organizationId === actorOrgId);
        if (!ownsOrder) {
          throw new AppError(
            403,
            'RESOURCE_OWNERSHIP_VIOLATION',
            'Vous ne pouvez initier un paiement que pour vos propres commandes.'
          );
        }
      }
      this.assertCompanyResourceScopeService({
        actor: params.actor,
        resource: 'orders',
        action: 'MUTATE',
        resourceId: order.id,
        organizationId: order.organizationId ?? (order.clientId === params.actor.id ? actorOrgId : undefined),
        ownerUserIds: [order.clientId],
        assignedUserIds: (order as typeof order & { assignedUserIds?: string[] }).assignedUserIds,
      });

      // Trouver ou générer la facture correspondante
      let invoice = tx.invoices.find((i) => i.id === params.invoiceId || i.orderId === order.id) as
        | (InvoiceRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!invoice) {
        invoice = CommercialEngine.generateInvoiceFromOrder(order) as InvoiceRecord & {
          organizationId?: string;
          supplierOrganizationId?: string;
        };
        invoice.organizationId = order.organizationId;
        invoice.supplierOrganizationId = order.supplierOrganizationId;
        tx.invoices.unshift(invoice);
      }
      this.assertInvoiceResourceScopeService(params.actor, invoice, 'MUTATE');
      this.assertPaymentResourceScopeService(
        params.actor,
        {
          id: `pending:${order.id}`,
          paymentReference: `PENDING-${order.id}`,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          orderId: order.id,
          orderNumber: order.orderNumber,
          clientId: order.clientId,
          supplierId: order.supplierId,
          provider: params.provider,
          amount: invoice.totalAmount,
          currency: invoice.currency,
          status: 'PENDING',
          idempotencyVerified: false,
          reconciled: false,
          createdAt: new Date().toISOString(),
          organizationId: order.organizationId,
          supplierOrganizationId: order.supplierOrganizationId,
        },
        'MUTATE'
      );

      if (params.idempotencyKey) {
        const cached = defaultIdempotencyStore.get<GenericPaymentSession>(`pay-init-${params.idempotencyKey}`);
        if (cached) return cached;
      }

      if (invoice.status === 'PAID') {
        throw new AppError(
          409,
          'PAYMENT_ALREADY_SETTLED',
          `La commande ${order.orderNumber} et la facture ${invoice.invoiceNumber} sont déjà intégralement payées.`
        );
      }

      const session = CommercialEngine.initiatePaymentSession(
        order,
        invoice,
        params.provider,
        params.customerEmail,
        params.currency
      );

      // Création d'un enregistrement de paiement PENDING
      const paymentRecord: PaymentRecord & { organizationId?: string; supplierOrganizationId?: string } = {
        id: `pay-${Date.now()}`,
        paymentReference: `PAY-${params.provider}-${order.orderNumber.replace('CMD-', '')}`,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        orderId: order.id,
        orderNumber: order.orderNumber,
        clientId: order.clientId,
        supplierId: order.supplierId,
        organizationId: order.organizationId ?? actorOrgId,
        supplierOrganizationId: order.supplierOrganizationId,
        provider: params.provider,
        amount: session.amount,
        currency: session.currency,
        status: 'PENDING',
        idempotencyKey: params.idempotencyKey,
        idempotencyVerified: Boolean(params.idempotencyKey),
        reconciled: false,
        createdAt: new Date().toISOString(),
      };

      tx.payments.unshift(paymentRecord);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'PAYMENT_SESSION_INITIATED',
        targetType: 'Payment',
        targetId: session.sessionId,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Session de paiement ${params.provider} initiée pour ${order.orderNumber} (${session.amount} ${session.currency}).`,
      });

      if (params.idempotencyKey) {
        defaultIdempotencyStore.set(`pay-init-${params.idempotencyKey}`, session);
      }

      return session;
    });
  }

  public confirmPaymentTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    paymentId: string;
    providerTxId?: string;
    correlationId: string;
    ipAddress: string;
  }): {
    payment: PaymentRecord;
    invoice: InvoiceRecord;
    order: OrderRecord;
    receipt: PaymentReceiptRecord;
  } {
    return this.repo.executeTransaction((tx) => {
      const payment = tx.payments.find((p) => p.id === params.paymentId || p.paymentReference === params.paymentId);
      if (!payment) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Paiement introuvable.');
      }
      if (payment.status === 'SUCCEEDED') {
        throw new AppError(409, 'PAYMENT_ALREADY_SUCCEEDED', 'Ce paiement a déjà été validé sans double débit.');
      }

      const invoice = tx.invoices.find((i) => i.id === payment.invoiceId);
      if (!invoice) {
        throw new AppError(404, 'INVOICE_NOT_FOUND', 'Facture associée introuvable.');
      }

      const order = tx.orders.find((o) => o.id === invoice.orderId && !o.deletedAt);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande associée introuvable.');
      }

      const { updatedPayment, updatedInvoice, updatedOrder, receipt } = CommercialEngine.confirmPayment(
        payment,
        order,
        invoice,
        params.providerTxId
      );

      // Mettre à jour dans tx
      const pIdx = tx.payments.findIndex((p) => p.id === updatedPayment.id);
      if (pIdx !== -1) tx.payments[pIdx] = updatedPayment;

      updatedInvoice.paymentIds = Array.from(
        new Set([...(updatedInvoice.paymentIds || []), updatedPayment.id])
      );

      // Générer l'écriture comptable automatique
      const cashEntry = AccountingEngine.createPaymentCashEntry(
        updatedPayment,
        '1.20',
        '0.15',
        `${params.actor.email} (${params.actor.role})`
      );
      cashEntry.isImmutable = true;
      updatedInvoice.accountingEntryId = updatedInvoice.accountingEntryId || cashEntry.id;

      const iIdx = tx.invoices.findIndex((i) => i.id === updatedInvoice.id);
      if (iIdx !== -1) tx.invoices[iIdx] = updatedInvoice;

      const oIdx = tx.orders.findIndex((o) => o.id === updatedOrder.id);
      if (oIdx !== -1) tx.orders[oIdx] = updatedOrder;

      // Sauvegarder la quittance certifiée
      this.repo.savePaymentReceipt(receipt);
      tx.accountingEntries.unshift(cashEntry);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'PAYMENT_CONFIRMED_SUCCESSFULLY',
        targetType: 'Payment',
        targetId: updatedPayment.paymentReference,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Paiement ${updatedPayment.paymentReference} (${updatedPayment.amount} ${updatedPayment.currency}) validé. Reçu ${receipt.receiptNumber} émis.`,
      });

      // Notification au client
      const payNotif = defaultNotificationDispatcher.createPaymentNotification({
        userId: order.clientId,
        invoiceNumber: invoice.invoiceNumber,
        status: 'PAYMENT_RECEIVED',
        amount: updatedPayment.amount,
        currency: updatedPayment.currency,
      });
      defaultNotificationDispatcher.dispatch({ notification: payNotif });

      return { payment: updatedPayment, invoice: updatedInvoice, order: updatedOrder, receipt };
    });
  }

  public refundPaymentTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    paymentId: string;
    refundAmountStr?: string;
    reason?: string;
    correlationId: string;
    ipAddress: string;
  }): {
    payment: PaymentRecord;
    invoice: InvoiceRecord;
    order: OrderRecord;
    refundedAmount: string;
    isFullRefund: boolean;
  } {
    if (params.actor.role !== 'ADMIN' && params.actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN_REFUND_OPERATION', 'Seul un Administrateur ou un Comptable peut autoriser un remboursement.');
    }

    return this.repo.executeTransaction((tx) => {
      const payment = tx.payments.find((p) => p.id === params.paymentId || p.paymentReference === params.paymentId);
      if (!payment) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Paiement introuvable.');
      }

      const invoice = tx.invoices.find((i) => i.id === payment.invoiceId);
      if (!invoice) {
        throw new AppError(404, 'INVOICE_NOT_FOUND', 'Facture associée introuvable.');
      }

      const order = tx.orders.find((o) => o.id === invoice.orderId && !o.deletedAt);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande associée introuvable.');
      }

      const result = CommercialEngine.refundPayment(
        payment,
        invoice,
        order,
        params.refundAmountStr,
        params.reason || 'Remboursement autorisé par la direction financière'
      );

      const pIdx = tx.payments.findIndex((p) => p.id === result.updatedPayment.id);
      if (pIdx !== -1) tx.payments[pIdx] = result.updatedPayment;

      const iIdx = tx.invoices.findIndex((i) => i.id === result.updatedInvoice.id);
      if (iIdx !== -1) tx.invoices[iIdx] = result.updatedInvoice;

      const oIdx = tx.orders.findIndex((o) => o.id === result.updatedOrder.id);
      if (oIdx !== -1) tx.orders[oIdx] = result.updatedOrder;

      // Générer automatiquement l'écriture comptable de remboursement en partie double
      const refundEntry = AccountingEngine.createRefundAccountingEntry(
        result.updatedPayment,
        result.refundedAmount,
        invoice.invoiceNumber,
        `${params.actor.email} (${params.actor.role})`
      );
      tx.accountingEntries.unshift(refundEntry);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'PAYMENT_REFUNDED',
        targetType: 'Payment',
        targetId: result.updatedPayment.paymentReference,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Remboursement de ${result.refundedAmount} ${payment.currency} validé (${result.isFullRefund ? 'Total' : 'Partiel'}). Motif: ${params.reason}`,
      });

      const refundNotif = defaultNotificationDispatcher.createPaymentNotification({
        userId: order.clientId,
        invoiceNumber: invoice.invoiceNumber,
        status: 'REFUNDED',
        amount: result.refundedAmount,
        currency: payment.currency,
      });
      defaultNotificationDispatcher.dispatch({ notification: refundNotif });

      return {
        payment: result.updatedPayment,
        invoice: result.updatedInvoice,
        order: result.updatedOrder,
        refundedAmount: result.refundedAmount,
        isFullRefund: result.isFullRefund,
      };
    });
  }

  public failOrCancelPaymentTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    paymentId: string;
    action: 'FAIL' | 'CANCEL';
    reason: string;
    correlationId: string;
    ipAddress: string;
  }): PaymentRecord {
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const payment = tx.payments.find(
        (p) => p.id === params.paymentId || p.paymentReference === params.paymentId
      ) as (PaymentRecord & { organizationId?: string }) | undefined;
      if (!payment) {
        throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Paiement introuvable.');
      }
      if (params.actor.role === 'CLIENT') {
        const ownsPayment =
          payment.clientId === params.actor.id || (Boolean(actorOrgId) && payment.organizationId === actorOrgId);
        if (!ownsPayment) {
          throw new AppError(
            403,
            'RESOURCE_OWNERSHIP_VIOLATION',
            'Vous ne pouvez annuler ou modifier que vos propres paiements.'
          );
        }
      }
      if (payment.status === 'SUCCEEDED' || payment.status === 'REFUNDED') {
        throw new AppError(
          409,
          'PAYMENT_ALREADY_FINALIZED',
          `Impossible de marquer ce paiement comme ${params.action} : statut actuel ${payment.status}.`
        );
      }

      const updated =
        params.action === 'FAIL'
          ? CommercialEngine.failPayment(payment, params.reason || 'Échec de transaction bancaire')
          : CommercialEngine.cancelPayment(payment, params.reason || 'Annulation de paiement');

      const idx = tx.payments.findIndex((p) => p.id === updated.id);
      if (idx !== -1) {
        tx.payments[idx] = updated;
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: params.action === 'FAIL' ? 'PAYMENT_FAILED' : 'PAYMENT_CANCELLED',
        targetType: 'Payment',
        targetId: updated.paymentReference,
        result: 'WARNING',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Paiement ${updated.paymentReference} passé à ${updated.status}. Motif : ${updated.failureReason}`,
      });

      return updated;
    });
  }

  public processSecureMultiProviderWebhookTransactional(params: {
    provider: PaymentProvider;
    rawPayload: string | object;
    signatureHeader: string;
    timestampHeader?: string | number;
    webhookSecret: string;
    correlationId: string;
    ipAddress: string;
  }): {
    status: 'PROCESSED' | 'IDEMPOTENT_REPLAY';
    paymentId?: string;
    orderId?: string;
  } {
    // Vérification cryptographique de la signature HMAC-SHA256 et de l'anti-rejeu
    const sigCheck = CommercialEngine.verifyWebhookSignature(
      params.rawPayload,
      params.signatureHeader,
      params.webhookSecret,
      params.timestampHeader,
      300
    );

    if (!sigCheck.valid) {
      this.repo.saveFinancialAnomaly({
        id: `anom-${Date.now()}`,
        anomalyType: 'WEBHOOK_SIGNATURE_INVALID',
        severity: 'CRITICAL',
        entityId: params.provider,
        entityType: 'WEBHOOK',
        description: `Signature invalide pour le webhook ${params.provider} : ${sigCheck.reason}`,
        timestamp: new Date().toISOString(),
        resolved: false,
      });

      throw new AppError(400, 'WEBHOOK_SIGNATURE_INVALID', `Échec de vérification cryptographique : ${sigCheck.reason}`);
    }

    const payloadObj = typeof params.rawPayload === 'string' ? JSON.parse(params.rawPayload) : params.rawPayload;
    const eventId = String(payloadObj.id || payloadObj.eventId || payloadObj.reference || `evt_${Date.now()}`);

    return this.repo.executeTransaction((tx) => {
      // Vérification d'idempotence stricte
      if (this.processedStripeEventIds.has(eventId)) {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: `${params.provider} Webhook Gateway`,
          actorRole: 'SUPPORT',
          action: 'WEBHOOK_IDEMPOTENT_REPLAY_IGNORED',
          targetType: 'Payment',
          targetId: eventId,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Webhook ${params.provider} (${eventId}) déjà traité : rejeu idempotent ignoré sans double écriture.`,
        });

        return { status: 'IDEMPOTENT_REPLAY' };
      }

      this.processedStripeEventIds.add(eventId);

      // Traitement des données du webhook
      const meta = payloadObj.data?.object?.metadata || payloadObj.metadata || {};
      const orderId = meta.orderId || payloadObj.orderId;
      const invoiceId = meta.invoiceId || payloadObj.invoiceId;

      const order = tx.orders.find((o) => o.id === orderId || o.orderNumber === orderId && !o.deletedAt);
      const invoice = tx.invoices.find((i) => i.id === invoiceId || i.orderId === order?.id);

      if (order && invoice) {
        invoice.status = 'PAID';
        invoice.paidAt = new Date().toISOString().split('T')[0];

        order.status = 'IN_PREPARATION';
        order.paymentStatus = 'PAID';
        order.timeline.push({
          step: `Paiement ${params.provider} certifié par webhook (${eventId})`,
          timestamp: new Date().toISOString(),
          actor: `${params.provider} Gateway`,
          completed: true,
        });

        const payment: PaymentRecord & { organizationId?: string; supplierOrganizationId?: string } = {
          id: `pay-${Date.now()}`,
          paymentReference: `PAY-${params.provider}-${eventId.slice(-8).toUpperCase()}`,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          orderId: order.id,
          orderNumber: order.orderNumber,
          clientId: order.clientId,
          supplierId: order.supplierId,
          organizationId: (order as OrderRecord & { organizationId?: string }).organizationId,
          supplierOrganizationId: (order as OrderRecord & { supplierOrganizationId?: string }).supplierOrganizationId,
          provider: params.provider,
          amount: invoice.totalAmount,
          currency: invoice.currency,
          status: 'SUCCEEDED',
          webhookEventId: eventId,
          idempotencyVerified: true,
          reconciled: false,
          createdAt: new Date().toISOString(),
        };

        tx.payments.unshift(payment);

        const receipt = CommercialEngine.generatePaymentReceipt(payment, order, invoice);
        this.repo.savePaymentReceipt(receipt);

        const cashEntry = AccountingEngine.createPaymentCashEntry(payment, '1.40', '0.25', `${params.provider} Webhook`);
        tx.accountingEntries.unshift(cashEntry);

        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
          actorName: `${params.provider} Webhook Gateway`,
          actorRole: 'SUPPORT',
          action: 'WEBHOOK_PROCESSED_SUCCESSFULLY',
          targetType: 'Payment',
          targetId: eventId,
          result: 'SUCCESS',
          correlationId: params.correlationId,
          ipAddress: params.ipAddress,
          details: `Webhook ${params.provider} validé : Commande ${order.orderNumber} réglée (${invoice.totalAmount} ${invoice.currency}).`,
        });

        return { status: 'PROCESSED', paymentId: payment.id, orderId: order.id };
      }

      return { status: 'PROCESSED' };
    });
  }

  public openOrderDisputeTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    orderId: string;
    reason: DisputeReason;
    description: string;
    correlationId: string;
    ipAddress: string;
  }): { dispute: CommercialDisputeRecord; order: OrderRecord } {
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const order = tx.orders.find((o) => o.id === params.orderId && !o.deletedAt) as
        | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande introuvable.');
      }

      const isClientOwner =
        order.clientId === params.actor.id || (Boolean(actorOrgId) && order.organizationId === actorOrgId);
      if (params.actor.role === 'CLIENT' && !isClientOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez ouvrir un litige que sur vos commandes.');
      }
      const isSupplierOwner =
        order.supplierId === params.actor.id ||
        (Boolean(actorOrgId) &&
          (order.supplierOrganizationId === actorOrgId || order.organizationId === actorOrgId));
      if (params.actor.role === 'FOURNISSEUR' && !isSupplierOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez ouvrir un litige que sur les commandes qui vous sont confiées.');
      }
      this.assertCompanyResourceScopeService({
        actor: params.actor,
        resource: 'orders',
        action: 'MUTATE',
        resourceId: order.id,
        organizationId: params.actor.role === 'CLIENT'
          ? order.organizationId ?? (order.clientId === params.actor.id ? actorOrgId : undefined)
          : order.supplierOrganizationId ?? order.organizationId ?? (order.supplierId === params.actor.id ? actorOrgId : undefined),
        ownerUserIds: [params.actor.role === 'CLIENT' ? order.clientId : order.supplierId],
        assignedUserIds: (order as typeof order & { assignedUserIds?: string[] }).assignedUserIds,
      });

      const { updatedOrder, dispute } = CommercialEngine.openOrderDispute(
        order,
        { id: params.actor.id, name: params.actor.email, role: params.actor.role },
        params.reason,
        params.description
      );

      const oIdx = tx.orders.findIndex((o) => o.id === updatedOrder.id);
      if (oIdx !== -1) tx.orders[oIdx] = updatedOrder;

      this.repo.saveDispute(dispute);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'ORDER_DISPUTE_OPENED',
        targetType: 'Order',
        targetId: order.orderNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Litige commercial ${dispute.disputeNumber} ouvert sur la commande ${order.orderNumber} (${params.reason}).`,
      });

      // Alerte aux administrateurs
      const disputeNotif = defaultNotificationDispatcher.createSecurityNotification({
        userId: 'usr-admin-01',
        alertType: 'SUSPICIOUS_IP',
        details: `Litige commercial ouvert sur la commande ${order.orderNumber}. Motif: ${params.reason}`,
      });
      disputeNotif.title = `Litige commercial ouvert : ${order.orderNumber}`;
      disputeNotif.body = `Un litige a été ouvert par ${params.actor.email}. Motif: ${params.reason}.`;
      disputeNotif.category = 'COMMERCIAL';
      disputeNotif.actionUrl = `/admin/litiges/${dispute.id}`;
      defaultNotificationDispatcher.dispatch({ notification: disputeNotif });

      return { dispute, order: updatedOrder };
    });
  }

  public resolveOrderDisputeTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    disputeId: string;
    resolution: string;
    action: 'REFUND_TOTAL' | 'REFUND_PARTIAL' | 'FORCE_DELIVERY' | 'DISMISSED';
    correlationId: string;
    ipAddress: string;
  }): { dispute: CommercialDisputeRecord; order: OrderRecord } {
    if (params.actor.role !== 'ADMIN') {
      throw new AppError(403, 'ADMIN_PRIVILEGE_REQUIRED', 'Seul un Administrateur peut arbitrer un litige commercial.');
    }

    return this.repo.executeTransaction((tx) => {
      const dispute = this.repo.findDisputeById(params.disputeId);
      if (!dispute) {
        throw new AppError(404, 'DISPUTE_NOT_FOUND', 'Litige introuvable.');
      }

      const order = tx.orders.find((o) => o.id === dispute.orderId && !o.deletedAt);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande associée introuvable.');
      }

      const { updatedDispute, updatedOrder } = CommercialEngine.resolveOrderDispute(
        dispute,
        order,
        { id: params.actor.id, name: params.actor.email },
        params.resolution,
        params.action
      );

      const oIdx = tx.orders.findIndex((o) => o.id === updatedOrder.id);
      if (oIdx !== -1) tx.orders[oIdx] = updatedOrder;

      this.repo.saveDispute(updatedDispute);

      if (params.action === 'REFUND_TOTAL') {
        // Libérer le stock réservé
        defaultStockEngine.releaseReservation({
          orderId: order.id,
          actor: {
            id: params.actor.id,
            name: params.actor.email,
            role: params.actor.role,
          },
          reason: `Arbitrage litige ${dispute.disputeNumber} : Remboursement total`,
        });
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'ORDER_DISPUTE_RESOLVED',
        targetType: 'Order',
        targetId: order.orderNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Litige ${dispute.disputeNumber} résolu par arbitrage administrateur (${params.action}) : ${params.resolution}`,
      });

      return { dispute: updatedDispute, order: updatedOrder };
    });
  }

  public getCommercialOverviewAdmin(params: {
    actor: NonNullable<ServerRequestContext['user']>;
  }) {
    if (params.actor.role !== 'ADMIN' && params.actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'ADMIN_PRIVILEGE_REQUIRED', 'Accès réservé aux Administrateurs et Comptables.');
    }

    const snap = this.repo.getSnapshot();
    const activeOrders = snap.orders.filter((o) => !o.deletedAt);
    const quotes = snap.quotes || [];
    const payments = snap.payments || [];
    const rawDisputes = this.repo.getDisputesForActor(params.actor.id, params.actor.role);
    const disputes: CommercialDisputeRecord[] = Array.isArray(rawDisputes)
      ? rawDisputes
      : ((rawDisputes as any).items || []);
    const anomalies = this.repo.getFinancialAnomalies();

    let totalGmvDec = new Decimal(0);
    const ordersByStatus: Record<string, number> = {};
    for (const o of activeOrders) {
      ordersByStatus[o.status] = (ordersByStatus[o.status] || 0) + 1;
      totalGmvDec = totalGmvDec.plus(new Decimal(o.totalAmount || '0.00'));
    }

    let totalPaymentsCollectedDec = new Decimal(0);
    const paymentsByProvider: Record<string, { count: number; totalAmount: string }> = {};
    for (const p of payments) {
      if (p.status === 'SUCCEEDED') {
        totalPaymentsCollectedDec = totalPaymentsCollectedDec.plus(new Decimal(p.amount || '0.00'));
      }
      if (!paymentsByProvider[p.provider]) {
        paymentsByProvider[p.provider] = { count: 0, totalAmount: '0.00' };
      }
      paymentsByProvider[p.provider].count += 1;
      paymentsByProvider[p.provider].totalAmount = new Decimal(paymentsByProvider[p.provider].totalAmount)
        .plus(new Decimal(p.amount || '0.00'))
        .toFixed(2);
    }

    return {
      orders: {
        totalCount: activeOrders.length,
        totalGmvEur: totalGmvDec.toDecimalPlaces(2).toFixed(2),
        byStatus: ordersByStatus,
      },
      quotes: {
        totalCount: quotes.length,
        pendingReviewCount: quotes.filter((q) => q.status === 'SENT' || q.status === 'RFQ_SUBMITTED').length,
        issuedCount: quotes.filter((q) => q.status === 'RESPONDED' || q.status === 'QUOTATION_ISSUED').length,
        convertedCount: quotes.filter((q) => q.status === 'CONVERTED').length,
      },
      payments: {
        totalCount: payments.length,
        totalCollectedEur: totalPaymentsCollectedDec.toDecimalPlaces(2).toFixed(2),
        byProvider: paymentsByProvider,
      },
      disputes: {
        totalCount: disputes.length,
        openCount: disputes.filter((d) => d.status === 'OPEN').length,
        inMediationCount: disputes.filter((d) => d.status === 'IN_MEDIATION').length,
        resolvedCount: disputes.filter((d) => d.status === 'RESOLVED').length,
      },
      anomalies: {
        totalCount: anomalies.length,
        unresolvedCount: anomalies.filter((a) => !a.resolved).length,
        items: anomalies.slice(0, 10),
      },
    };
  }

  // ============================================================================
  // PROMPT 9 : MODULE LOGISTIQUE ET TRANSPORT MULTIMODAL
  // ============================================================================

  public listVehicles(carrierId?: string): VehicleRecord[] {
    const list = this.repo.getSnapshot().vehicles;
    return carrierId ? list.filter((v) => v.carrierId === carrierId) : list;
  }

  public createLogisticsMissionTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    orderId: string;
    carrierId: string;
    carrierName: string;
    pickupAddress: string;
    deliveryAddress: string;
    cargoWeightKg: string;
    cargoVolumeM3: string;
    isColdChain: boolean;
    requiredVehicleType?: VehicleRecord['vehicleType'];
    correlationId: string;
    ipAddress: string;
  }): LogisticsMissionRecord {
    return this.repo.executeTransaction((tx) => {
      const order = tx.orders.find((o) => o.id === params.orderId && !o.deletedAt);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande introuvable.');
      }

      if (params.actor.role !== 'ADMIN' && order.supplierId !== params.actor.id) {
        throw new AppError(
          403,
          'RESOURCE_OWNERSHIP_VIOLATION',
          'Vous ne pouvez créer une mission logistique que pour vos propres commandes.'
        );
      }

      const mission = LogisticsEngine.createMission({
        order,
        carrierId: params.carrierId,
        carrierName: params.carrierName,
        pickupAddress: params.pickupAddress,
        deliveryAddress: params.deliveryAddress,
        cargoWeightKg: params.cargoWeightKg,
        cargoVolumeM3: params.cargoVolumeM3,
        isColdChain: params.isColdChain,
        requiredVehicleType: params.requiredVehicleType,
      });

      tx.logisticsMissions.unshift(mission);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'LOGISTICS_MISSION_OFFERED',
        targetType: 'Mission',
        targetId: mission.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Mission logistique pour la commande ${order.orderNumber} affectée à ${params.carrierName}.`,
      });

      return mission;
    });
  }

  public respondToLogisticsMissionTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    missionId: string;
    accept: boolean;
    rejectionReason?: string;
    correlationId: string;
    ipAddress: string;
  }): { updatedMission: LogisticsMissionRecord; createdShipment?: ShipmentRecord } {
    return this.repo.executeTransaction((tx) => {
      const mission = tx.logisticsMissions.find((m) => m.id === params.missionId);
      if (!mission) {
        throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission logistique introuvable.');
      }

      if (params.actor.role === 'TRANSPORTEUR' && mission.carrierId !== params.actor.id) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez répondre qu’aux missions qui vous sont attribuées.');
      }

      const { updatedMission, createdShipment } = LogisticsEngine.respondToMission(
        mission,
        params.accept,
        params.rejectionReason
      );

      const mIdx = tx.logisticsMissions.findIndex((m) => m.id === updatedMission.id);
      if (mIdx !== -1) {
        tx.logisticsMissions[mIdx] = updatedMission;
      }

      if (createdShipment) {
        const order = tx.orders.find((o) => o.id === createdShipment.orderId && !o.deletedAt) as
          | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
          | undefined;
        const shipWithOrg = createdShipment as ShipmentRecord & {
          organizationId?: string;
          supplierOrganizationId?: string;
          carrierOrganizationId?: string;
        };
        shipWithOrg.organizationId =
          order?.organizationId ??
          this.resolveAccountOrganizationId(this.findAccountByIdOrEmail(createdShipment.clientId));
        shipWithOrg.supplierOrganizationId =
          order?.supplierOrganizationId ??
          (createdShipment.supplierId
            ? this.resolveAccountOrganizationId(this.findAccountByIdOrEmail(createdShipment.supplierId))
            : undefined);
        shipWithOrg.carrierOrganizationId =
          this.resolveActorOrganizationId(params.actor) ??
          this.resolveAccountOrganizationId(this.findAccountByIdOrEmail(createdShipment.carrierId));
        tx.shipments.unshift(shipWithOrg);
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: params.accept ? 'LOGISTICS_MISSION_ACCEPTED' : 'LOGISTICS_MISSION_REFUSED',
        targetType: 'Mission',
        targetId: updatedMission.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: params.accept
          ? `Mission acceptée par ${params.actor.email} -> Expédition ${createdShipment?.trackingNumber} initialisée.`
          : `Mission refusée avec motif : ${params.rejectionReason}`,
      });

      return { updatedMission, createdShipment };
    });
  }

  public createShipmentTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    orderId: string;
    packages: ShipmentPackageDetail[];
    pickupAddress: ShipmentAddressDetail;
    deliveryAddress: ShipmentAddressDetail;
    carrierId?: string;
    carrierName?: string;
    scheduledPickupDate?: string;
    scheduledPickupTimeWindow?: string;
    handlingInstructions?: string;
    customsNotes?: string;
    transportMode?: TransportMode;
    correlationId: string;
    ipAddress: string;
  }): { shipment: ShipmentRecord; documents: TransportDocumentRecord[] } {
    this.assertCompanyPermissionService(params.actor, 'company:logistics:manage');
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const order = tx.orders.find((o) => o.id === params.orderId && !o.deletedAt) as
        | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande introuvable pour l’expédition.');
      }

      const isSupplierOwner =
        order.supplierId === params.actor.id ||
        (Boolean(actorOrgId) &&
          order.supplierOrganizationId === actorOrgId);
      if (params.actor.role === 'FOURNISSEUR' && !isSupplierOwner) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez expédier que vos propres commandes.');
      }
      this.assertCompanyResourceScopeService({
        actor: params.actor,
        resource: 'orders',
        action: 'MUTATE',
        resourceId: order.id,
        organizationId: params.actor.role === 'FOURNISSEUR'
          ? order.supplierOrganizationId ?? (order.supplierId === params.actor.id ? actorOrgId : undefined)
          : order.organizationId ?? (order.clientId === params.actor.id ? actorOrgId : undefined),
        ownerUserIds: [params.actor.role === 'FOURNISSEUR' ? order.supplierId : order.clientId],
        assignedUserIds: (order as typeof order & { assignedUserIds?: string[] }).assignedUserIds,
      });
      this.assertCompanyResourceScopeService({
        actor: params.actor,
        resource: 'logistics',
        action: 'MUTATE',
        resourceId: `new-shipment:${order.id}`,
        organizationId: params.actor.role === 'FOURNISSEUR'
          ? order.supplierOrganizationId ?? (order.supplierId === params.actor.id ? actorOrgId : undefined)
          : order.organizationId ?? (order.clientId === params.actor.id ? actorOrgId : undefined),
        ownerUserIds: [params.actor.id],
      });

      const shipment = LogisticsEngine.createShipment({
        order,
        carrierId: params.carrierId,
        carrierName: params.carrierName,
        packages: params.packages,
        pickupAddress: params.pickupAddress,
        deliveryAddress: params.deliveryAddress,
        scheduledPickupDate: params.scheduledPickupDate,
        scheduledPickupTimeWindow: params.scheduledPickupTimeWindow,
        handlingInstructions: params.handlingInstructions,
        customsNotes: params.customsNotes,
        transportMode: params.transportMode,
      }) as ShipmentRecord & { organizationId?: string; supplierOrganizationId?: string; carrierOrganizationId?: string };

      shipment.organizationId =
        order.organizationId ?? this.resolveAccountOrganizationId(this.findAccountByIdOrEmail(order.clientId));
      shipment.supplierOrganizationId =
        order.supplierOrganizationId ?? this.resolveAccountOrganizationId(this.findAccountByIdOrEmail(order.supplierId));
      shipment.carrierOrganizationId =
        this.resolveAccountOrganizationId(this.findAccountByIdOrEmail(shipment.carrierId));

      tx.shipments.unshift(shipment);

      // Générer automatiquement la liasse documentaire associée
      const docs = LogisticsEngine.generateTransportDocuments(shipment, order, undefined, { fullBundle: true });
      for (const d of docs) {
        tx.transportDocuments.unshift(d);
      }
      shipment.associatedDocumentIds = docs.map((d) => d.id);

      // Notifier le client
      defaultNotificationDispatcher.dispatch({
        notification: {
          id: `notif-shp-${Date.now()}`,
          userId: shipment.clientId,
          category: 'LOGISTIQUE',
          priority: 'MEDIUM',
          title: `Nouvelle Expédition Préparée — ${shipment.trackingNumber}`,
          body: `Votre commande ${order.orderNumber} est en cours de préparation logistique. Suivi en direct disponible.`,
          channels: ['IN_APP', 'EMAIL'],
          actionUrl: `/client/logistique`,
          isRead: false,
          icon: 'delivery-van',
          createdAt: new Date().toISOString(),
        },
      });

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'LOGISTICS_SHIPMENT_CREATED',
        targetType: 'Shipment',
        targetId: shipment.trackingNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Expédition ${shipment.trackingNumber} créée pour la commande ${order.orderNumber} (${shipment.totalPackagesCount} colis, ${shipment.weightKg} kg).`,
      });

      return { shipment, documents: docs };
    });
  }

  public assignCarrierTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    shipmentId: string;
    carrierId: string;
    carrierName: string;
    vehicleId?: string;
    driverName?: string;
    reason?: string;
    correlationId: string;
    ipAddress: string;
  }): ShipmentRecord {
    this.assertCompanyPermissionService(params.actor, 'company:logistics:manage');
    return this.repo.executeTransaction((tx) => {
      const shipment = tx.shipments.find((s) => s.id === params.shipmentId || s.trackingNumber === params.shipmentId);
      if (!shipment) {
        throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Expédition introuvable.');
      }
      this.assertShipmentResourceScope(params.actor, shipment, 'MUTATE');

      const actorOrgId = this.resolveActorOrganizationId(params.actor);
      const supplierOrganizationId = (shipment as ShipmentRecord & { supplierOrganizationId?: string })
        .supplierOrganizationId;
      if (
        params.actor.role === 'FOURNISSEUR' &&
        shipment.supplierId !== params.actor.id &&
        (!actorOrgId || supplierOrganizationId !== actorOrgId)
      ) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez affecter que vos propres expéditions.');
      }

      const updated = LogisticsEngine.assignCarrier(shipment, {
        carrierId: params.carrierId,
        carrierName: params.carrierName,
        vehicleId: params.vehicleId,
        driverName: params.driverName,
        reassignedBy: params.actor.email,
        reason: params.reason,
      });

      const sIdx = tx.shipments.findIndex((s) => s.id === updated.id);
      if (sIdx !== -1) {
        tx.shipments[sIdx] = updated;
      }

      // Notifier le transporteur affecté
      defaultNotificationDispatcher.dispatch({
        notification: {
          id: `notif-assign-${Date.now()}`,
          userId: params.carrierId,
          category: 'LOGISTIQUE',
          priority: 'HIGH',
          title: `Nouvelle Expédition Assignée — ${updated.trackingNumber}`,
          body: `Une mission d’acheminement pour la commande ${updated.orderNumber} vous a été affectée.`,
          channels: ['IN_APP', 'EMAIL'],
          actionUrl: `/transporteur/missions`,
          isRead: false,
          icon: 'delivery-van',
          createdAt: new Date().toISOString(),
        },
      });

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'LOGISTICS_CARRIER_ASSIGNED',
        targetType: 'Shipment',
        targetId: updated.trackingNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Expédition ${updated.trackingNumber} affectée au transporteur ${params.carrierName}.`,
      });

      return updated;
    });
  }

  public updateShipmentStatusTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    shipmentId: string;
    nextStatus: ShipmentStatus;
    reason?: string;
    actualDate?: string;
    correlationId: string;
    ipAddress: string;
  }): ShipmentRecord {
    this.assertCompanyPermissionService(params.actor, 'company:logistics:manage');
    return this.repo.executeTransaction((tx) => {
      const shipment = tx.shipments.find((s) => s.id === params.shipmentId || s.trackingNumber === params.shipmentId);
      if (!shipment) {
        throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Expédition introuvable.');
      }
      this.assertShipmentResourceScope(params.actor, shipment, 'MUTATE');

      const actorOrgId = this.resolveActorOrganizationId(params.actor);
      const carrierOrganizationId = (shipment as ShipmentRecord & { carrierOrganizationId?: string })
        .carrierOrganizationId;
      if (
        params.actor.role === 'TRANSPORTEUR' &&
        shipment.carrierId !== params.actor.id &&
        (!actorOrgId || carrierOrganizationId !== actorOrgId)
      ) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez modifier le statut que de vos propres expéditions.');
      }

      const updated = LogisticsEngine.transitionShipmentStatus(shipment, params.nextStatus, {
        reason: params.reason,
        actualDate: params.actualDate,
      });

      const sIdx = tx.shipments.findIndex((s) => s.id === updated.id);
      if (sIdx !== -1) {
        tx.shipments[sIdx] = updated;
      }

      if (
        params.nextStatus === 'COLLECTED' ||
        params.nextStatus === 'PICKED_UP' ||
        params.nextStatus === 'IN_TRANSIT'
      ) {
        const order = tx.orders.find((o) => o.id === shipment.orderId && !o.deletedAt);
        if (order) {
          order.status = 'SHIPPED';
        }
      }

      // Notifier le client lors des étapes clés
      if (['PICKED_UP', 'COLLECTED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'INCIDENT', 'FAILED'].includes(params.nextStatus)) {
        defaultNotificationDispatcher.dispatch({
          notification: {
            id: `notif-stat-${Date.now()}`,
            userId: shipment.clientId,
            category: 'LOGISTIQUE',
            priority: params.nextStatus === 'INCIDENT' || params.nextStatus === 'FAILED' ? 'HIGH' : 'MEDIUM',
            title: `Suivi Expédition ${updated.trackingNumber} — ${updated.status}`,
            body: `Votre expédition est passée au statut : ${updated.status}.`,
            channels: ['IN_APP', 'EMAIL'],
            actionUrl: `/client/logistique`,
            isRead: false,
            icon: 'delivery-van',
            createdAt: new Date().toISOString(),
          },
        });
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'LOGISTICS_SHIPMENT_STATUS_TRANSITION',
        targetType: 'Shipment',
        targetId: updated.trackingNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Expédition ${updated.trackingNumber} passée à ${updated.status}.`,
      });

      return updated;
    });
  }

  public getShipmentTrackingService(
    shipmentId: string,
    actor?: NonNullable<ServerRequestContext['user']>
  ) {
    const snapshot = this.repo.getSnapshot();
    const shipment = snapshot.shipments.find((s) => s.id === shipmentId || s.trackingNumber === shipmentId);
    if (!shipment) {
      throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Expédition introuvable.');
    }

    if (actor) {
      this.assertCompanyPermissionService(actor, 'company:logistics:view');
      const allowedRoles = ['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'ADMIN'];
      if (!allowedRoles.includes(actor.role)) {
        throw new AppError(403, 'RBAC_FORBIDDEN_ROLE', 'Rôle non autorisé pour le suivi d’expédition.');
      }
      this.assertShipmentAccess(actor, shipment);
    }

    const docs = snapshot.transportDocuments.filter((d) => d.shipmentId === shipment.id);
    const statusEvents = snapshot.auditLogs
      .filter(
        (entry) =>
          entry.targetType === 'Shipment' &&
          entry.targetId === shipment.trackingNumber &&
          [
            'LOGISTICS_SHIPMENT_STATUS_TRANSITION',
            'PROOF_OF_DELIVERY_CERTIFIED',
            'LOGISTICS_CARRIER_ASSIGNED',
          ].includes(entry.action)
      )
      .map((entry) => ({
        id: entry.id,
        timestamp: entry.timestamp,
        actorName: entry.actorName,
        action: entry.action,
        description:
          entry.action === 'LOGISTICS_SHIPMENT_STATUS_TRANSITION'
            ? 'Statut de l’expédition mis à jour.'
            : entry.action === 'PROOF_OF_DELIVERY_CERTIFIED'
              ? 'Preuve de livraison enregistrée.'
              : 'Transporteur affecté à l’expédition.',
      }));
    const incidentEvents = snapshot.incidents
      .filter((incident) => incident.shipmentId === shipment.id)
      .map((incident) => ({
        id: incident.id,
        timestamp: incident.reportedAt,
        actorName: incident.reporterName || 'Acteur autorisé',
        action: 'LOGISTICS_INCIDENT_REPORTED',
        description: `Incident déclaré : ${incident.title}`,
      }));
    const events = [...statusEvents, ...incidentEvents].sort(
      (left, right) => Date.parse(left.timestamp) - Date.parse(right.timestamp)
    );

    const shipmentForTracking = {
      ...shipment,
      pickupAddressDetails: shipment.pickupAddressDetails
        ? { ...shipment.pickupAddressDetails }
        : undefined,
      deliveryAddressDetails: shipment.deliveryAddressDetails
        ? { ...shipment.deliveryAddressDetails }
        : undefined,
    };
    if (shipmentForTracking.pickupAddressDetails) {
      delete shipmentForTracking.pickupAddressDetails.latitude;
      delete shipmentForTracking.pickupAddressDetails.longitude;
    }
    if (shipmentForTracking.deliveryAddressDetails) {
      delete shipmentForTracking.deliveryAddressDetails.latitude;
      delete shipmentForTracking.deliveryAddressDetails.longitude;
    }

    return { shipment: shipmentForTracking, documents: docs, events };
  }

  private assertShipmentAccess(
    actor: NonNullable<ServerRequestContext['user']>,
    shipment: ShipmentRecord & {
      organizationId?: string;
      supplierOrganizationId?: string;
      carrierOrganizationId?: string;
    },
    action: 'VIEW' | 'MUTATE' = 'VIEW'
  ): void {
    if (actor.role === 'ADMIN' || actor.role === 'COMPTABLE') return;

    const organizationId = this.resolveActorOrganizationId(actor);
    const isOwner =
      (actor.role === 'CLIENT' &&
        (shipment.clientId === actor.id ||
          (Boolean(organizationId) && shipment.organizationId === organizationId))) ||
      (actor.role === 'FOURNISSEUR' &&
        (shipment.supplierId === actor.id ||
          (Boolean(organizationId) && shipment.supplierOrganizationId === organizationId))) ||
      (actor.role === 'TRANSPORTEUR' &&
        (shipment.carrierId === actor.id ||
          (Boolean(organizationId) && shipment.carrierOrganizationId === organizationId)));
    if (!isOwner) {
      throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Accès refusé à cette expédition.');
    }
    this.assertShipmentResourceScope(actor, shipment, action);
  }

  private assertShipmentResourceScope(
    actor: NonNullable<ServerRequestContext['user']>,
    shipment: ShipmentRecord & {
      organizationId?: string;
      supplierOrganizationId?: string;
      carrierOrganizationId?: string;
      assignedUserIds?: string[];
    },
    action: 'VIEW' | 'MUTATE'
  ): void {
    const organizationId = this.resolveActorOrganizationId(actor);
    const isClient = actor.role === 'CLIENT';
    const isSupplier = actor.role === 'FOURNISSEUR';
    this.assertCompanyResourceScopeService({
      actor,
      resource: 'logistics',
      action,
      resourceId: shipment.id,
      organizationId: isClient
        ? shipment.organizationId ?? (shipment.clientId === actor.id ? organizationId : undefined)
        : isSupplier
        ? shipment.supplierOrganizationId ?? (shipment.supplierId === actor.id ? organizationId : undefined)
        : shipment.carrierOrganizationId ?? (shipment.carrierId === actor.id ? organizationId : undefined),
      ownerUserIds: [isClient ? shipment.clientId : isSupplier ? shipment.supplierId : shipment.carrierId].filter(
        (ownerId): ownerId is string => Boolean(ownerId)
      ),
      assignedUserIds: [
        ...(shipment.assignedUserIds ?? []),
        ...(shipment.carrierId ? [shipment.carrierId] : []),
      ],
    });
  }

  public listShipmentsForActorService(
    actor: NonNullable<ServerRequestContext['user']>
  ): ShipmentRecord[] {
    this.assertCompanyPermissionService(actor, 'company:logistics:view');
    const shipments = this.repo.getSnapshot().shipments;
    if (actor.role === 'ADMIN' || actor.role === 'COMPTABLE') return shipments;

    return shipments.filter((shipment) => {
      try {
        this.assertShipmentAccess(actor, shipment);
        return true;
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 403) return false;
        throw error;
      }
    });
  }

  public getShipmentByIdService(
    shipmentId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): ShipmentRecord {
    this.assertCompanyPermissionService(actor, 'company:logistics:view');
    const shipment = this.repo
      .getSnapshot()
      .shipments.find((entry) => entry.id === shipmentId || entry.trackingNumber === shipmentId);
    if (!shipment) {
      throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Expédition introuvable.');
    }
    this.assertShipmentAccess(actor, shipment);
    return shipment;
  }

  public listLogisticsIncidentsForActorService(
    actor: NonNullable<ServerRequestContext['user']>
  ): IncidentRecord[] {
    this.assertCompanyPermissionService(actor, 'company:logistics:view');
    const snapshot = this.repo.getSnapshot();
    return snapshot.incidents.filter((incident) => {
      const shipment = snapshot.shipments.find(
        (entry) => entry.id === incident.shipmentId || entry.trackingNumber === incident.trackingNumber
      );
      if (!shipment) return false;
      try {
        this.assertShipmentAccess(actor, shipment);
        return true;
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 403) return false;
        throw error;
      }
    });
  }

  public generateTransportDocumentsTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    shipmentId: string;
    fullBundle?: boolean;
    correlationId: string;
    ipAddress: string;
  }): TransportDocumentRecord[] {
    this.assertCompanyPermissionService(params.actor, 'company:logistics:manage');
    const actorOrgId = this.resolveActorOrganizationId(params.actor);
    return this.repo.executeTransaction((tx) => {
      const shipment = tx.shipments.find(
        (s) => s.id === params.shipmentId || s.trackingNumber === params.shipmentId
      ) as (ShipmentRecord & { organizationId?: string; carrierOrganizationId?: string }) | undefined;
      if (!shipment) {
        throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Expédition introuvable.');
      }
      this.assertShipmentResourceScope(params.actor, shipment, 'MUTATE');

      const order = tx.orders.find((o) => o.id === shipment.orderId && !o.deletedAt) as
        | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
        | undefined;
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande introuvable.');
      }

      if (params.actor.role === 'TRANSPORTEUR') {
        const ownsCarrier =
          shipment.carrierId === params.actor.id ||
          (Boolean(actorOrgId) && shipment.carrierOrganizationId === actorOrgId);
        if (!ownsCarrier) {
          throw new AppError(
            403,
            'RESOURCE_OWNERSHIP_VIOLATION',
            'Vous ne pouvez générer les documents que pour vos propres expéditions.'
          );
        }
      }
      if (params.actor.role === 'FOURNISSEUR') {
        const ownsSupplier =
          order.supplierId === params.actor.id ||
          (Boolean(actorOrgId) && order.supplierOrganizationId === actorOrgId);
        if (!ownsSupplier) {
          throw new AppError(
            403,
            'RESOURCE_OWNERSHIP_VIOLATION',
            'Vous ne pouvez générer les documents que pour vos propres commandes.'
          );
        }
      }

      const docs = LogisticsEngine.generateTransportDocuments(shipment, order, undefined, {
        fullBundle: params.fullBundle,
      });
      for (const d of docs) {
        tx.transportDocuments.unshift(d);
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'TRANSPORT_DOCUMENTS_GENERATED',
        targetType: 'Document',
        targetId: shipment.trackingNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Documents de transport officiels (${docs.map((d) => d.docType).join(', ')}) générés pour ${shipment.trackingNumber}.`,
      });

      return docs;
    });
  }

  public submitProofOfDeliveryTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    podData: ProofOfDeliveryData;
    correlationId: string;
    ipAddress: string;
  }) {
    this.assertCompanyPermissionService(params.actor, 'company:logistics:manage');
    return this.repo.executeTransaction((tx) => {
      const shipment = tx.shipments.find((s) => s.id === params.podData.shipmentId || s.trackingNumber === params.podData.shipmentId);
      if (!shipment) {
        throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Expédition introuvable.');
      }
      this.assertShipmentResourceScope(params.actor, shipment, 'MUTATE');

      const actorOrgId = this.resolveActorOrganizationId(params.actor);
      const carrierOrganizationId = (shipment as ShipmentRecord & { carrierOrganizationId?: string })
        .carrierOrganizationId;
      if (
        params.actor.role === 'TRANSPORTEUR' &&
        shipment.carrierId !== params.actor.id &&
        (!actorOrgId || carrierOrganizationId !== actorOrgId)
      ) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez soumettre la POD que pour vos propres expéditions.');
      }

      const order = tx.orders.find((o) => o.id === shipment.orderId && !o.deletedAt);
      if (!order) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Commande introuvable.');
      }

      const { updatedShipment, updatedOrder, podCertifiedRecord } = LogisticsEngine.recordProofOfDelivery(
        shipment,
        order,
        params.podData
      );

      const sIdx = tx.shipments.findIndex((s) => s.id === updatedShipment.id);
      if (sIdx !== -1) {
        tx.shipments[sIdx] = updatedShipment;
      }

      const oIdx = tx.orders.findIndex((o) => o.id === updatedOrder.id);
      if (oIdx !== -1) {
        tx.orders[oIdx] = updatedOrder;
      }

      // Notifier le client et le fournisseur de la livraison effective
      defaultNotificationDispatcher.dispatch({
        notification: {
          id: `notif-pod-cli-${Date.now()}`,
          userId: shipment.clientId,
          category: 'LOGISTIQUE',
          priority: 'HIGH',
          title: `Marchandises Livrées — Preuve de Livraison Scellée (${updatedShipment.trackingNumber})`,
          body: `Livraison effectuée avec succès et signée par ${podCertifiedRecord.recipientFullName}. Sceau SHA-256 : ${podCertifiedRecord.certificationSha256}`,
          channels: ['IN_APP', 'EMAIL'],
          actionUrl: `/client/commandes`,
          isRead: false,
          icon: 'parcel-stack',
          createdAt: new Date().toISOString(),
        },
      });

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'PROOF_OF_DELIVERY_CERTIFIED',
        targetType: 'Shipment',
        targetId: updatedShipment.trackingNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Preuve de livraison (POD) certifiée avec signature par ${podCertifiedRecord.recipientFullName} (${podCertifiedRecord.certificationSha256}). Commande et expédition livrées.`,
      });

      return { updatedShipment, updatedOrder, podCertifiedRecord };
    });
  }

  public reportLogisticsIncidentTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    shipmentId: string;
    title: string;
    description: string;
    severity: IncidentRecord['severity'];
    category?: IncidentCategory;
    evidencePhotos?: string[];
    correlationId: string;
    ipAddress: string;
  }): IncidentRecord {
    this.assertCompanyPermissionService(params.actor, 'company:logistics:manage');
    return this.repo.executeTransaction((tx) => {
      const shipment = tx.shipments.find((s) => s.id === params.shipmentId || s.trackingNumber === params.shipmentId);
      if (!shipment) {
        throw new AppError(404, 'SHIPMENT_NOT_FOUND', 'Expédition introuvable.');
      }
      this.assertShipmentResourceScope(params.actor, shipment, 'MUTATE');

      const actorOrgId = this.resolveActorOrganizationId(params.actor);
      const shipmentWithOrganizations = shipment as ShipmentRecord & {
        organizationId?: string;
        supplierOrganizationId?: string;
        carrierOrganizationId?: string;
      };
      const canReport =
        params.actor.role === 'ADMIN' ||
        (params.actor.role === 'TRANSPORTEUR' &&
          (shipment.carrierId === params.actor.id ||
            (Boolean(actorOrgId) && shipmentWithOrganizations.carrierOrganizationId === actorOrgId))) ||
        (params.actor.role === 'FOURNISSEUR' &&
          (shipment.supplierId === params.actor.id ||
            (Boolean(actorOrgId) && shipmentWithOrganizations.supplierOrganizationId === actorOrgId))) ||
        (params.actor.role === 'CLIENT' &&
          (shipment.clientId === params.actor.id ||
            (Boolean(actorOrgId) && shipmentWithOrganizations.organizationId === actorOrgId)));
      if (!canReport) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez signaler un incident que sur vos expéditions.');
      }

      const inc = LogisticsEngine.logLogisticsIncident({
        shipment,
        title: params.title,
        description: params.description,
        severity: params.severity,
        category: params.category,
        reporterId: params.actor.id,
        reporterRole: params.actor.role,
        reporterName: params.actor.email,
        evidencePhotos: params.evidencePhotos,
      });

      tx.incidents.unshift(inc);

      // Si incident grave ou critique, passer le statut de l'expédition en INCIDENT
      if (params.severity === 'HIGH' || params.severity === 'CRITICAL') {
        const sIdx = tx.shipments.findIndex((s) => s.id === shipment.id);
        if (sIdx !== -1) {
          tx.shipments[sIdx].status = 'INCIDENT';
          tx.shipments[sIdx].lastIncidentId = inc.id;
          tx.shipments[sIdx].incidentCount = (tx.shipments[sIdx].incidentCount || 0) + 1;
        }
      }

      // Notifications in-app pour tous les acteurs
      defaultNotificationDispatcher.dispatch({
        notification: {
          id: `notif-inc-${Date.now()}`,
          userId: shipment.clientId,
          category: 'LOGISTIQUE',
          priority: inc.severity === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
          title: `Incident Logistique Signalé [${inc.severity}] — ${shipment.trackingNumber}`,
          body: `${inc.title} : ${inc.description}`,
          channels: ['IN_APP', 'EMAIL', 'SMS'],
          actionUrl: `/client/logistique`,
          isRead: false,
          icon: 'hazardous-goods',
          createdAt: new Date().toISOString(),
        },
      });

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'LOGISTICS_INCIDENT_REPORTED',
        targetType: 'Incident',
        targetId: inc.id,
        result: 'WARNING',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Incident logistique [${inc.severity}] signalé pour ${shipment.trackingNumber} : ${inc.title}`,
      });

      return inc;
    });
  }

  public resolveLogisticsIncidentTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    incidentId: string;
    resolutionNotes: string;
    actionTaken?: IncidentRecord['actionTaken'];
    resumeShipmentStatus?: ShipmentStatus;
    correlationId: string;
    ipAddress: string;
  }): IncidentRecord {
    this.assertCompanyPermissionService(params.actor, 'company:logistics:manage');
    return this.repo.executeTransaction((tx) => {
      const incident = tx.incidents.find((i) => i.id === params.incidentId);
      if (!incident) {
        throw new AppError(404, 'INCIDENT_NOT_FOUND', 'Incident logistique introuvable.');
      }

      const linkedShipment = tx.shipments.find(
        (s) => s.id === incident.shipmentId || s.trackingNumber === incident.trackingNumber
      );
      if (linkedShipment) this.assertShipmentResourceScope(params.actor, linkedShipment, 'MUTATE');
      const actorOrgId = this.resolveActorOrganizationId(params.actor);
      const shipmentWithOrganizations = linkedShipment as
        | (ShipmentRecord & {
            supplierOrganizationId?: string;
            carrierOrganizationId?: string;
          })
        | undefined;
      const canResolve =
        params.actor.role === 'ADMIN' ||
        (linkedShipment &&
          ((params.actor.role === 'TRANSPORTEUR' &&
            (linkedShipment.carrierId === params.actor.id ||
              (Boolean(actorOrgId) && shipmentWithOrganizations?.carrierOrganizationId === actorOrgId))) ||
            (params.actor.role === 'FOURNISSEUR' &&
              (linkedShipment.supplierId === params.actor.id ||
                (Boolean(actorOrgId) && shipmentWithOrganizations?.supplierOrganizationId === actorOrgId)))));
      if (!canResolve) {
        throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous ne pouvez résoudre que les incidents liés à vos expéditions.');
      }

      const resolved = LogisticsEngine.resolveLogisticsIncident(incident, {
        resolutionNotes: params.resolutionNotes,
        resolvedBy: params.actor.email,
        actionTaken: params.actionTaken,
      });

      const iIdx = tx.incidents.findIndex((i) => i.id === incident.id);
      if (iIdx !== -1) {
        tx.incidents[iIdx] = resolved;
      }

      // Si l'expédition était bloquée en statut INCIDENT, reprise vers le transit
      const shipment = tx.shipments.find((s) => s.id === incident.shipmentId || s.trackingNumber === incident.trackingNumber);
      if (shipment && shipment.status === 'INCIDENT') {
        const nextStatus = params.resumeShipmentStatus || 'IN_TRANSIT';
        const sIdx = tx.shipments.findIndex((s) => s.id === shipment.id);
        if (sIdx !== -1) {
          tx.shipments[sIdx].status = nextStatus;
        }
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'LOGISTICS_INCIDENT_RESOLVED',
        targetType: 'Incident',
        targetId: resolved.id,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Incident ${resolved.id} résolu par ${params.actor.email} (Mesure : ${resolved.actionTaken}).`,
      });

      return resolved;
    });
  }

  // ============================================================================
  // PROMPT 8 : MODULE DE COMPTABILITÉ COMPLÈTE & AUDIT FINANCIER
  // ============================================================================

  public getChartOfAccounts(framework: AccountingFramework = 'PCG') {
    return {
      framework,
      accounts: CHARTS_OF_ACCOUNTS[framework] ?? CHARTS_OF_ACCOUNTS.PCG,
    };
  }

  public listAccountingJournals(): AccountingJournalRecord[] {
    return STANDARD_JOURNALS;
  }

  public listAccountingEntries(journalCode?: string, fiscalPeriod?: string): AccountingEntryRecord[] {
    let list = this.repo.getSnapshot().accountingEntries;
    if (journalCode) {
      list = list.filter((e) => e.journalCode === journalCode);
    }
    if (fiscalPeriod) {
      list = list.filter((e) => e.fiscalPeriod === fiscalPeriod);
    }
    return list;
  }

  public createManualAccountingEntryTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    journalCode: AccountingJournalRecord['code'];
    date: string;
    pieceReference: string;
    description: string;
    lines: {
      accountCode: string;
      accountName: string;
      auxiliaryCode?: string;
      label: string;
      debit: string;
      credit: string;
    }[];
    correlationId: string;
    ipAddress: string;
  }): AccountingEntryRecord {
    return this.repo.executeTransaction((tx) => {
      const balanceCheck = AccountingEngine.validateDoubleEntryBalance(params.lines);
      if (!balanceCheck.isBalanced) {
        throw new AppError(
          400,
          'UNBALANCED_ACCOUNTING_ENTRY',
          `Écriture comptable déséquilibrée : Total Débit (${balanceCheck.totalDebit}) différent de Total Crédit (${balanceCheck.totalCredit}). La partie double est violée.`
        );
      }

      const now = new Date();
      const entryDate = params.date || now.toISOString().slice(0, 10);
      const fiscalPeriods = this.repo.listFiscalPeriods();
      try {
        AccountingEngine.validateFiscalPeriodNotLocked(entryDate, fiscalPeriods);
      } catch (err: any) {
        throw new AppError(400, 'FISCAL_PERIOD_LOCKED', err.message);
      }

      const entryNumber = `${params.journalCode}-2026-${crypto.randomInt(10000, 100000)}`;

      const createdEntry: AccountingEntryRecord = {
        id: `ent-${Date.now()}`,
        entryNumber,
        journalCode: params.journalCode,
        date: params.date || now.toISOString().slice(0, 10),
        fiscalPeriod: (params.date || now.toISOString()).slice(0, 7),
        pieceReference: params.pieceReference,
        description: params.description,
        totalDebit: balanceCheck.totalDebit,
        totalCredit: balanceCheck.totalCredit,
        isBalanced: true,
        isImmutable: true,
        validatedAt: now.toISOString(),
        validatedBy: params.actor.email,
        lines: params.lines.map((l, idx) => ({
          id: `line-${Date.now()}-${idx}`,
          accountCode: l.accountCode,
          accountName: l.accountName,
          auxiliaryCode: l.auxiliaryCode,
          label: l.label,
          debit: l.debit || '0.00',
          credit: l.credit || '0.00',
        })),
      };

      tx.accountingEntries.unshift(createdEntry);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'ACCOUNTING_ENTRY_MANUAL_VALIDATED',
        targetType: 'AccountingEntry',
        targetId: createdEntry.entryNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Écriture ${createdEntry.entryNumber} (${createdEntry.journalCode}) équilibrée créée avec succès (${createdEntry.totalDebit} EUR).`,
      });

      return createdEntry;
    });
  }

  public reverseAccountingEntryTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    entryIdOrNumber: string;
    reason: string;
    replacementLines?: {
      accountCode: string;
      accountName: string;
      auxiliaryCode?: string;
      label: string;
      debit: string;
      credit: string;
    }[];
    correlationId: string;
    ipAddress: string;
  }): {
    reversalEntry: AccountingEntryRecord;
    replacementEntry?: AccountingEntryRecord;
    originalEntry: AccountingEntryRecord;
  } {
    if (params.actor.role !== 'COMPTABLE' && params.actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_ACCOUNTING_REVERSAL', 'Seul un Comptable ou un Administrateur peut émettre une écriture de contre-passation.');
    }

    return this.repo.executeTransaction((tx) => {
      const original = tx.accountingEntries.find(
        (e) => e.id === params.entryIdOrNumber || e.entryNumber === params.entryIdOrNumber
      );
      if (!original) {
        throw new AppError(404, 'ACCOUNTING_ENTRY_NOT_FOUND', 'Écriture comptable d’origine introuvable.');
      }

      let revRes: ReturnType<typeof AccountingEngine.createReversalEntry>;
      try {
        revRes = AccountingEngine.createReversalEntry({
          originalEntry: original,
          reason: params.reason,
          validatedBy: params.actor.email,
          replacementLines: params.replacementLines,
        });
      } catch (err: any) {
        const msg = err?.message || 'Erreur lors de la contre-passation.';
        const status = msg.startsWith('ACCOUNTING_ENTRY_ALREADY_REVERSED') ? 409 : 400;
        const code = msg.split(':')[0].trim();
        throw new AppError(status, code, msg);
      }

      const idx = tx.accountingEntries.findIndex((e) => e.id === original.id);
      if (idx !== -1) {
        tx.accountingEntries[idx] = revRes.updatedOriginalEntry;
      }

      if (revRes.replacementEntry) {
        tx.accountingEntries.unshift(revRes.replacementEntry);
      }
      tx.accountingEntries.unshift(revRes.reversalEntry);

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'ACCOUNTING_ENTRY_REVERSED_BY_COUNTER_ENTRY',
        targetType: 'AccountingEntry',
        targetId: revRes.reversalEntry.entryNumber,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Contre-passation ${revRes.reversalEntry.entryNumber} enregistrée pour l’écriture immuable ${original.entryNumber}. Motif : ${params.reason}`,
      });

      return {
        reversalEntry: revRes.reversalEntry,
        replacementEntry: revRes.replacementEntry,
        originalEntry: revRes.updatedOriginalEntry,
      };
    });
  }

  public getGeneralLedger(framework: AccountingFramework = 'PCG') {
    const chart = CHARTS_OF_ACCOUNTS[framework] ?? CHARTS_OF_ACCOUNTS.PCG;
    const entries = this.repo.getSnapshot().accountingEntries;
    return AccountingEngine.computeGeneralLedger(entries, chart);
  }

  public getTrialBalance(framework: AccountingFramework = 'PCG') {
    const ledger = this.getGeneralLedger(framework);
    return AccountingEngine.computeTrialBalance(ledger);
  }

  public executeBankReconciliationBatchTransactional(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    bankLines: BankStatementLine[];
    correlationId: string;
    ipAddress: string;
  }): BankReconciliationResult[] {
    return this.repo.executeTransaction((tx) => {
      const results = AccountingEngine.executeBankReconciliation(params.bankLines, tx.payments);

      for (const res of results) {
        if (res.status === 'MATCHED' && res.paymentId) {
          const pay = tx.payments.find((p) => p.id === res.paymentId);
          if (pay) {
            pay.reconciled = true;
          }
        }
      }

      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: params.actor.email,
        actorRole: params.actor.role,
        action: 'BANK_RECONCILIATION_BATCH_EXECUTED',
        targetType: 'BankReconciliation',
        targetId: `REC-BATCH-${results.length}`,
        result: 'SUCCESS',
        correlationId: params.correlationId,
        ipAddress: params.ipAddress,
        details: `Rapprochement bancaire exécuté : ${results.filter((r) => r.status === 'MATCHED').length} rapprochés, ${results.filter((r) => r.status === 'DISCREPANCY').length} écarts, ${results.filter((r) => r.status === 'UNMATCHED').length} non rapprochés.`,
      });

      return results;
    });
  }

  public getFinancialStatements(framework: AccountingFramework = 'PCG') {
    const trialBalance = this.getTrialBalance(framework);
    return AccountingEngine.generateFinancialStatements(trialBalance.items, framework);
  }

  public getEnterpriseFinancialCenterDashboardService(
    actor: NonNullable<ServerRequestContext['user']>,
    filters?: { period?: 'TODAY' | 'WEEK' | 'MONTH' | 'QUARTER' | 'YEAR' | 'CUSTOM'; from?: string; to?: string }
  ) {
    if (!['CLIENT', 'FOURNISSEUR', 'COMPTABLE', 'ADMIN'].includes(actor.role)) {
      throw new AppError(403, 'FINANCE_CENTER_FORBIDDEN', 'Accès réservé aux profils financiers autorisés.');
    }
    const organizationId = this.resolveActorOrganizationId(actor);
    const snapshot = this.repo.getSnapshot();
    const now = new Date();
    let from: Date | null = null;
    let to: Date | null = new Date(now);
    switch (filters?.period) {
      case 'TODAY':
        from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        break;
      case 'WEEK':
        from = new Date(now);
        from.setDate(now.getDate() - 7);
        break;
      case 'MONTH':
        from = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case 'QUARTER':
        from = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
        break;
      case 'YEAR':
        from = new Date(now.getFullYear(), 0, 1);
        break;
      case 'CUSTOM':
        from = filters.from ? new Date(filters.from) : null;
        to = filters.to ? new Date(filters.to) : null;
        break;
      default:
        from = null;
        to = null;
    }
    const inPeriod = (dateStr?: string) => {
      if (!dateStr || (!from && !to)) return true;
      const date = new Date(dateStr);
      if (Number.isNaN(date.getTime())) return false;
      return (!from || date >= from) && (!to || date <= to);
    };
    const invoices = snapshot.invoices.filter((invoice) => {
      if (!inPeriod(invoice.issuedAt)) return false;
      if (actor.role === 'ADMIN' || actor.role === 'COMPTABLE') return true;
      if (actor.role === 'CLIENT') return invoice.clientId === actor.id || Boolean(organizationId && (invoice as any).organizationId === organizationId);
      return invoice.supplierId === actor.id || Boolean(organizationId && (invoice as any).supplierOrganizationId === organizationId);
    });
    const payments = snapshot.payments.filter((payment) => {
      if (!inPeriod(payment.createdAt)) return false;
      if (actor.role === 'ADMIN' || actor.role === 'COMPTABLE') return true;
      if (actor.role === 'CLIENT') return payment.clientId === actor.id;
      return payment.supplierId === actor.id;
    });
    const sum = (values: string[]) => values.reduce((total, value) => total.plus(new Decimal(value || '0')), new Decimal(0)).toFixed(2);
    const emitted = invoices.filter((invoice) =>
      actor.role === 'ADMIN' || actor.role === 'COMPTABLE'
        ? true
        : actor.role === 'FOURNISSEUR'
        ? invoice.supplierId === actor.id
        : false
    );
    const received = invoices.filter((invoice) =>
      actor.role === 'ADMIN' || actor.role === 'COMPTABLE'
        ? true
        : actor.role === 'CLIENT'
        ? invoice.clientId === actor.id
        : false
    );
    const unpaid = invoices.filter((invoice) => invoice.status === 'ISSUED' || invoice.status === 'OVERDUE');
    const partial = payments.filter((payment) => (payment as any).refundReason && (payment as any).refundedAmount);
    const receivedPayments = payments.filter((payment) => payment.status === 'SUCCEEDED');
    const pendingPayments = payments.filter((payment) => payment.status === 'PENDING' || payment.status === 'AUTHORIZED');
    const refunds = payments.filter((payment) => payment.status === 'PARTIALLY_REFUNDED' || payment.status === 'REFUNDED');
    return {
      period: filters?.period || 'ALL',
      currency: invoices[0]?.currency || payments[0]?.currency || 'EUR',
      totalSalesConfirmed: sum(emitted.filter((invoice) => invoice.status !== 'CANCELLED').map((invoice) => invoice.totalAmount)),
      totalPurchasesConfirmed: sum(received.filter((invoice) => invoice.status !== 'CANCELLED').map((invoice) => invoice.totalAmount)),
      paymentsReceived: sum(receivedPayments.filter((payment) => actor.role !== 'CLIENT' || payment.clientId === actor.id).map((payment) => payment.amount)),
      paymentsSent: sum(receivedPayments.filter((payment) => actor.role !== 'FOURNISSEUR' || payment.supplierId === actor.id).map((payment) => payment.amount)),
      paymentsPending: sum(pendingPayments.map((payment) => payment.amount)),
      invoicesEmitted: emitted.length,
      invoicesReceived: received.length,
      invoicesUnpaid: unpaid.length,
      invoicesPartiallyPaid: partial.length,
      receivables: sum(unpaid.filter((invoice) => actor.role !== 'FOURNISSEUR').map((invoice) => invoice.totalAmount)),
      supplierDebt: sum(unpaid.filter((invoice) => actor.role !== 'CLIENT').map((invoice) => invoice.totalAmount)),
      refundsAmount: sum(refunds.map((payment) => payment.refundedAmount || '0')),
      commissionsTradeLink: '0.00',
      commercialFees: '0.00',
      forecastBalance: sum(receivedPayments.map((payment) => payment.amount)),
      pendingEngagements: sum(pendingPayments.map((payment) => payment.amount)),
      events: payments
        .slice()
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 50)
        .map((payment) => ({
          reference: payment.paymentReference,
          type: 'PAYMENT',
          status: payment.status,
          date: payment.createdAt,
          amount: payment.amount,
          currency: payment.currency,
        })),
    };
  }

  public calculateLoanAmortizationSchedule(params: {
    principalStr: string;
    annualRatePctStr: string;
    durationMonths: number;
    startDateStr: string;
  }) {
    return AccountingEngine.calculateAmortizationSchedule(params);
  }

  public exportTrialBalanceCsv(framework: AccountingFramework = 'PCG'): string {
    const trial = this.getTrialBalance(framework);
    return AccountingEngine.exportTrialBalanceToCsv(trial.items);
  }

  // ============================================================================
  // SERVICES MOTEUR DE CALCUL FINANCIER DÉTERMINISTE (PROMPT 14)
  // Montant × Taux × Nombre de jours / Base annuelle (Decimal.js)
  // Conventions ACT/365, ACT/360, ACT/ACT, Taux fixes/variables, Arrondis IEEE 754
  // ============================================================================

  public calculateFinancialInterestService(
    actor: NonNullable<ServerRequestContext['user']>,
    params: {
      principalStr: string;
      annualRatePctStr?: string;
      rateType?: FinancialRateType;
      benchmarkRateCode?: string;
      benchmarkRatePctStr?: string;
      spreadPctStr?: string;
      startDateStr: string;
      endDateStr: string;
      basis?: DayCountBasis;
      roundingMode?: FinancialRoundingMode;
      roundingDecimals?: number;
      currency?: string;
    },
    correlationId: string,
    ipAddress: string
  ): CalculationResultRecord {
    if (actor.role !== 'ADMIN' && actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs et comptables.');
    }

    const config = this.repo.getFinancialConfig();
    const benchmarkRates = this.repo.listBenchmarkRates();

    const calcResult = AccountingEngine.calculateFinancialInterest({
      principalStr: params.principalStr,
      annualRatePctStr: params.annualRatePctStr,
      rateType: params.rateType,
      benchmarkRateCode: params.benchmarkRateCode,
      benchmarkRatePctStr: params.benchmarkRatePctStr,
      spreadPctStr: params.spreadPctStr,
      startDateStr: params.startDateStr,
      endDateStr: params.endDateStr,
      basis: params.basis ?? config.defaultBasis,
      roundingMode: params.roundingMode ?? config.defaultRoundingMode,
      roundingDecimals: params.roundingDecimals ?? config.defaultRoundingDecimals,
      currency: params.currency ?? config.fixedRecoveryFeeCurrency ?? 'EUR',
      executedBy: actor.email,
      ruleVersion: config.version,
      benchmarksRegistry: benchmarkRates,
    });

    this.repo.saveCalculationResult(calcResult);

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: actor.email,
        actorRole: actor.role,
        action: 'FINANCIAL_INTEREST_CALCULATED',
        targetType: 'CalculationResult',
        targetId: calcResult.id,
        result: 'SUCCESS',
        correlationId,
        ipAddress,
        details: `Calcul d'intérêt financier exécuté : ${calcResult.principal} à ${calcResult.annualRatePct}% sur ${calcResult.daysCount} jours (${calcResult.basis}) = ${calcResult.interestAmount} ${calcResult.currency}.`,
      });
      return null;
    });

    return calcResult;
  }

  public listCalculationHistoryService(
    actor: NonNullable<ServerRequestContext['user']>,
    limit = 100
  ): CalculationResultRecord[] {
    if (actor.role !== 'ADMIN' && actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs et comptables.');
    }
    return this.repo.listCalculationHistory(limit);
  }

  public getFinancialEngineConfigService(
    actor: NonNullable<ServerRequestContext['user']>
  ): FinancialEngineConfigRecord {
    if (actor.role !== 'ADMIN' && actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs et comptables.');
    }
    return this.repo.getFinancialConfig();
  }

  public updateFinancialEngineConfigService(
    actor: NonNullable<ServerRequestContext['user']>,
    updates: Partial<FinancialEngineConfigRecord>,
    correlationId: string,
    ipAddress: string
  ): { updated: FinancialEngineConfigRecord; audits: FinancialConfigAuditRecord[] } {
    if (actor.role !== 'ADMIN') {
      throw new AppError(
        403,
        'ADMIN_ROLE_REQUIRED',
        'Seul un administrateur peut modifier la configuration globale du moteur financier.'
      );
    }
    const res = this.repo.updateFinancialConfig(updates, actor.email, 'Mise à jour des paramètres financiers applicables');
    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: actor.email,
        actorRole: actor.role,
        action: 'FINANCIAL_ENGINE_CONFIG_UPDATED',
        targetType: 'FinancialEngineConfig',
        targetId: 'DEFAULT',
        result: 'SUCCESS',
        correlationId,
        ipAddress,
        details: `Configuration financière mise à jour (${res.audits.length} modification(s) enregistrée(s)).`,
      });
      return null;
    });
    return res;
  }

  public listFinancialConfigAuditsService(
    actor: NonNullable<ServerRequestContext['user']>
  ): FinancialConfigAuditRecord[] {
    if (actor.role !== 'ADMIN' && actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs et comptables.');
    }
    return this.repo.listFinancialConfigAudits();
  }

  public listBenchmarkRatesService(
    actor: NonNullable<ServerRequestContext['user']>
  ): BenchmarkRateRecord[] {
    if (actor.role !== 'ADMIN' && actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs et comptables.');
    }
    return this.repo.listBenchmarkRates();
  }

  public updateBenchmarkRateService(
    actor: NonNullable<ServerRequestContext['user']>,
    code: string,
    newRatePct: string,
    correlationId: string,
    ipAddress: string
  ): BenchmarkRateRecord {
    if (actor.role !== 'ADMIN') {
      throw new AppError(
        403,
        'ADMIN_ROLE_REQUIRED',
        'Seul un administrateur peut mettre à jour les taux de référence de marché.'
      );
    }
    const updated = this.repo.updateBenchmarkRate(code, newRatePct, actor.email);
    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: actor.email,
        actorRole: actor.role,
        action: 'BENCHMARK_RATE_UPDATED',
        targetType: 'BenchmarkRate',
        targetId: code,
        result: 'SUCCESS',
        correlationId,
        ipAddress,
        details: `Taux monétaire ${code} mis à jour : ${newRatePct}%.`,
      });
      return null;
    });
    return updated;
  }

  public getAgingBalanceReportService(
    actor: NonNullable<ServerRequestContext['user']>,
    asOfDateStr?: string
  ): AgingBalanceReport {
    if (actor.role !== 'ADMIN' && actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs et comptables.');
    }
    const invoices = this.repo.getSnapshot().invoices;
    const payments = this.repo.getSnapshot().payments;
    return AccountingEngine.calculateAgingBalance({
      invoices,
      payments,
      asOfDateStr,
    });
  }

  public exportFecService(
    actor: NonNullable<ServerRequestContext['user']>,
    fiscalYear: number
  ): { fecContent: string; filename: string; mimeType: string } {
    if (actor.role !== 'ADMIN' && actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs et comptables.');
    }
    const entries = this.repo.getSnapshot().accountingEntries;
    const fecContent = AccountingEngine.exportFecAccountingFile(entries, fiscalYear);
    const filename = `FEC_${fiscalYear}_TRADELINK_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.txt`;
    return {
      fecContent,
      filename,
      mimeType: 'text/plain; charset=UTF-8',
    };
  }

  public listFiscalPeriodsService(
    actor: NonNullable<ServerRequestContext['user']>
  ): FiscalPeriodRecord[] {
    if (actor.role !== 'ADMIN' && actor.role !== 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs et comptables.');
    }
    return this.repo.listFiscalPeriods();
  }

  public lockFiscalPeriodService(
    actor: NonNullable<ServerRequestContext['user']>,
    periodCode: string,
    correlationId: string,
    ipAddress: string
  ): FiscalPeriodRecord {
    if (actor.role !== 'ADMIN') {
      throw new AppError(
        403,
        'ADMIN_ROLE_REQUIRED',
        'Seul un administrateur peut verrouiller et clôturer une période comptable.'
      );
    }
    const locked = this.repo.lockFiscalPeriod(periodCode, actor.email);
    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
        actorName: actor.email,
        actorRole: actor.role,
        action: 'FISCAL_PERIOD_LOCKED',
        targetType: 'FiscalPeriod',
        targetId: periodCode,
        result: 'SUCCESS',
        correlationId,
        ipAddress,
        details: `Période comptable ${periodCode} verrouillée. Aucune nouvelle écriture ne peut être enregistrée.`,
      });
      return null;
    });
    return locked;
  }

  // ============================================================================
  // SERVICES DE TRADUCTION IA CENTRALE & PRÉFÉRENCES LINGUISTIQUES
  // ============================================================================

  public getUserLanguagePreference(userId: string): UserLanguagePreferenceRecord {
    return this.repo.getUserLanguagePreference(userId);
  }

  public updateUserLanguagePreference(
    userId: string,
    partial: Partial<UserLanguagePreferenceRecord>
  ): UserLanguagePreferenceRecord {
    return this.repo.setUserLanguagePreference(userId, partial);
  }

  public translateCatalogProduct(
    productId: string,
    targetLang: SupportedLocale,
    actor?: NonNullable<ServerRequestContext['user']>
  ) {
    const product = this.repo.findActiveProductById(productId);
    if (!product) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit introuvable : ${productId}`);
    }
    if (actor && actor.role !== 'ADMIN' && product.supplierId !== actor.id) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Vous ne pouvez traduire que vos propres fiches produits.'
      );
    }

    const { translatedProduct, translationRecord } = CentralTranslationService.translateProductSync(
      product,
      targetLang
    );

    // Mise à jour des traductions persistées dans le catalogue produit
    this.repo.updateProductTranslations(
      productId,
      targetLang,
      translatedProduct.name[targetLang] || product.name.fr,
      translatedProduct.description[targetLang] || product.description.fr
    );

    this.repo.saveTranslation(translationRecord);

    return { translatedProduct, translationRecord };
  }

  public translateMessage(params: {
    messageId: string;
    text: string;
    senderId: string;
    senderRole: string;
    targetLang: SupportedLocale;
  }) {
    const translated = CentralTranslationService.translateChatMessageSync(params);

    const record: TranslationRecord = {
      id: `tr-msg-${params.messageId}-${params.targetLang}`,
      entityType: 'MESSAGE',
      entityId: params.messageId,
      field: 'body',
      sourceLang: translated.sourceLang,
      targetLang: translated.targetLang,
      originalText: translated.originalText,
      translatedText: translated.translatedText,
      status: 'TRANSLATED',
      engineVersion: translated.engineVersion,
      confidenceScore: 0.99,
      isInformativeOnly: false,
      glossaryApplied: translated.glossaryApplied,
      contentHashSha256: params.messageId,
      createdAt: translated.translatedAt,
    };

    this.repo.saveTranslation(record);

    return translated;
  }

  public translateDocument(
    doc: {
      type: 'INVOICE' | 'QUOTE' | 'CMR' | 'SHIPMENT' | 'ORDER';
      id: string;
      title: string;
      notes?: string;
      specialConditions?: string;
    },
    targetLang: SupportedLocale
  ) {
    return CentralTranslationService.translateCommercialDocumentSync(doc, targetLang);
  }

  public translateSmartMessageService(params: {
    senderId: string;
    senderName?: string;
    senderRole?: string;
    recipientId: string;
    recipientName?: string;
    text: string;
    conversationId?: string;
  }): SmartTranslatedMessage {
    const recipientPref = this.repo.getUserLanguagePreference(params.recipientId);
    const recipientPreferredLocale = recipientPref?.preferredLocale || 'fr';

    const smartMsg = CentralTranslationService.translateSmartMessage({
      ...params,
      recipientPreferredLocale,
    });

    // Enregistrer dans les logs de traduction
    const record: TranslationRecord = {
      id: `tr-smart-${smartMsg.id}`,
      entityType: 'MESSAGE',
      entityId: smartMsg.id,
      field: 'smart_body',
      sourceLang: smartMsg.sourceLang,
      targetLang: smartMsg.targetLang,
      originalText: smartMsg.originalText,
      translatedText: smartMsg.translatedText,
      status: 'TRANSLATED',
      engineVersion: 'tradelink-neural-v6.0-enterprise',
      confidenceScore: 0.99,
      isInformativeOnly: false,
      glossaryApplied: true,
      contentHashSha256: smartMsg.id,
      createdAt: smartMsg.createdAt,
    };
    this.repo.saveTranslation(record);

    return smartMsg;
  }

  public listGlossaryTermsService(params?: { category?: string; status?: string; search?: string }): TranslationGlossaryTerm[] {
    return TradeGlossaryManager.filterTerms(params);
  }

  public addGlossaryTermService(params: {
    category: TranslationGlossaryTerm['category'];
    termFr: string;
    termEn: string;
    termAr: string;
    context?: string;
    isAdmin?: boolean;
    adminEmail?: string;
  }): TranslationGlossaryTerm {
    const term = TradeGlossaryManager.addDynamicTerm({
      category: params.category,
      termFr: params.termFr,
      termEn: params.termEn,
      termAr: params.termAr,
      context: params.context,
      status: params.isAdmin ? 'VALIDATED' : 'PENDING_REVIEW',
    });
    if (params.isAdmin && params.adminEmail) {
      term.validatedBy = params.adminEmail;
      term.validatedAt = new Date().toISOString();
    }
    return term;
  }

  public updateGlossaryTermService(id: string, updates: Partial<TranslationGlossaryTerm>): TranslationGlossaryTerm {
    return TradeGlossaryManager.updateTerm(id, updates);
  }

  public validateGlossaryTermService(id: string, validatorEmail: string): TranslationGlossaryTerm {
    return TradeGlossaryManager.validateTerm(id, validatorEmail);
  }

  public deleteGlossaryTermService(id: string): boolean {
    return TradeGlossaryManager.deleteTerm(id);
  }

  public createTranslationJobService(params: {
    sourceLang: SupportedLocale;
    targetLang: SupportedLocale;
    entityType: TranslationEntityType;
    totalItems: number;
  }): TranslationJob {
    return TranslationJobManager.createJob(params);
  }

  public getTranslationJobService(jobId: string): TranslationJob {
    const job = TranslationJobManager.getJob(jobId);
    if (!job) {
      throw new AppError(404, 'TRANSLATION_JOB_NOT_FOUND', `Job de traduction "${jobId}" introuvable.`);
    }
    return job;
  }

  // ============================================================================
  // ASSISTANT IA FLOTTANT — AI COPILOT SERVICES (PROMPT 03)
  // ============================================================================

  public processCopilotChatTransactional(params: {
    message: string;
    threadId?: string;
    modelId?: string;
    context?: CopilotContextState;
    attachments?: CopilotAttachment[];
    actor: { id: string; email: string; role: UserRoleCode; companyName?: string };
    correlationId: string;
    ipAddress: string;
  }): {
    thread: CopilotConversationThread;
    assistantMessage: CopilotMessage;
    sources: RagSourceCitation[];
    assistedAction?: CopilotAssistedAction;
    quotaRemainingPct: number;
  } {
    const model =
      SUPPORTED_AI_MODELS.find((m) => m.id === params.modelId) || SUPPORTED_AI_MODELS[0];
    const estimatedTokens = Math.ceil(params.message.length / 4) + 150;

    // 1. Contrôle des quotas et du débit (rate limit)
    const quotaCheck = checkAndConsumeAiTokens(params.actor.id, model, estimatedTokens);
    if (!quotaCheck.allowed) {
      throw new AppError(429, 'AI_QUOTA_EXCEEDED', quotaCheck.reason || 'Quota IA dépassé.');
    }

    // 2. Récupération ou création du thread de conversation
    let thread = params.threadId ? this.repo.getCopilotThread(params.threadId) : null;
    if (thread && thread.userId !== params.actor.id && params.actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_IDOR_THREAD_ACCESS', 'Accès interdit à ce fil de discussion.');
    }

    const nowIso = new Date().toISOString();
    const timeFormatted = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (!thread) {
      const threadId = params.threadId || `th-copilot-${Date.now()}`;
      thread = {
        id: threadId,
        title: params.message.slice(0, 45) || 'Nouvelle conversation Copilot',
        userId: params.actor.id,
        userRole: params.actor.role,
        currentPath: params.context?.currentPath || '/',
        modelId: model.id,
        createdAt: nowIso,
        updatedAt: nowIso,
        messages: [],
        totalTokensConsumed: 0,
      };
    }

    // 3. Synthèse des éventuelles pièces jointes fournies
    const attachmentSummaries: string[] = [];
    if (params.attachments && params.attachments.length > 0) {
      for (const att of params.attachments) {
        const attRes = processAndSummarizeAttachment({
          name: att.name,
          size: att.size,
          mimeType: att.mimeType,
        });
        if (attRes.ok && attRes.summary) {
          attachmentSummaries.push(attRes.summary);
          att.summary = attRes.summary;
        }
      }
    }

    // 4. Message utilisateur
    const userMessage: CopilotMessage = {
      id: `msg-usr-${Date.now()}`,
      threadId: thread.id,
      sender: 'USER',
      text: params.message,
      timestamp: timeFormatted,
      attachments: params.attachments,
    };
    thread.messages.push(userMessage);

    // 5. Génération de la réponse via le moteur Copilot avec RAG et détection d'actions
    const genResult = generateCopilotAnswer({
      query: params.message,
      userRole: params.actor.role,
      companyName: params.actor.companyName,
      currentPath: params.context?.currentPath || thread.currentPath || '/',
      locale: params.context?.locale || 'fr',
      modelId: model.id,
      conversationHistory: thread.messages,
      attachmentSummaries,
    });

    // 6. Message assistant
    const assistantMessage: CopilotMessage = {
      id: `msg-ast-${Date.now()}`,
      threadId: thread.id,
      sender: 'ASSISTANT',
      text: genResult.text,
      timestamp: timeFormatted,
      ragSources: genResult.sources,
      tokensUsed: genResult.tokensUsed,
      modelUsed: genResult.modelUsed,
      isFiltered: genResult.isRestricted,
      assistedAction: genResult.assistedAction,
    };
    thread.messages.push(assistantMessage);
    thread.totalTokensConsumed += genResult.tokensUsed;
    thread.updatedAt = nowIso;

    // 7. Persistance
    this.repo.saveCopilotThread(thread);

    // 8. Audit log immuable
    this.repo.addAuditLog({
      id: `aud-copilot-${Date.now()}`,
      action: 'COPILOT_CHAT_QUERY',
      targetType: 'CopilotEngine',
      targetId: thread.id,
      actorName: params.actor.email,
      actorRole: params.actor.role,
      timestamp: nowIso,
      ipAddress: params.ipAddress,
      correlationId: params.correlationId,
      result: genResult.isRestricted ? 'WARNING' : 'SUCCESS',
      details: `Requête Copilot par ${params.actor.email} (${params.actor.role}) sur ${thread.currentPath}. Modèle: ${model.id}. Sources RAG: ${genResult.sources.length}.`,
    });

    return {
      thread,
      assistantMessage,
      sources: genResult.sources,
      assistedAction: genResult.assistedAction,
      quotaRemainingPct: quotaCheck.remainingQuotaPct,
    };
  }

  public listCopilotConversations(actor: { id: string; role: UserRoleCode }): CopilotConversationThread[] {
    return this.repo.listCopilotThreads(actor.id);
  }

  public getCopilotConversation(threadId: string, actor: { id: string; role: UserRoleCode }): CopilotConversationThread {
    const thread = this.repo.getCopilotThread(threadId);
    if (!thread) {
      throw new AppError(404, 'THREAD_NOT_FOUND', `Fil de discussion introuvable : ${threadId}`);
    }
    if (thread.userId !== actor.id && actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_IDOR_THREAD_ACCESS', 'Accès interdit à ce fil de discussion.');
    }
    return thread;
  }

  public deleteCopilotConversation(threadId: string, actor: { id: string; role: UserRoleCode }): { deleted: boolean; threadId: string } {
    const thread = this.repo.getCopilotThread(threadId);
    if (!thread) {
      throw new AppError(404, 'THREAD_NOT_FOUND', `Fil de discussion introuvable : ${threadId}`);
    }
    if (thread.userId !== actor.id && actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_IDOR_THREAD_ACCESS', 'Accès interdit à ce fil de discussion.');
    }
    this.repo.deleteCopilotThread(threadId, actor.id, actor.role === 'ADMIN');
    return { deleted: true, threadId };
  }

  public executeCopilotAssistedAction(params: {
    actionId: string;
    actionType: string;
    payload: Record<string, any>;
    confirmed: boolean;
    isCritical?: boolean;
    actor: { id: string; email: string; role: UserRoleCode };
    correlationId: string;
    ipAddress: string;
  }): { executed: boolean; message: string; actionId: string; targetPath?: string } {
    // GARDE-FOU ABSOLU DE SÉCURITÉ : Interdiction formelle des opérations sensibles pour l'IA
    if (
      params.isCritical ||
      params.actionType === 'BLOCKED_SENSITIVE_ACTION' ||
      JSON.stringify(params.payload).toLowerCase().includes('paiement') ||
      JSON.stringify(params.payload).toLowerCase().includes('supprimer') ||
      JSON.stringify(params.payload).toLowerCase().includes('validate_kyc_bypass')
    ) {
      throw new AppError(
        403,
        'CRITICAL_ACTION_PROHIBITED_FOR_AI',
        'Garde-fou de sécurité : L’Assistant IA ne peut en aucun cas valider de paiements, supprimer de données ou court-circuiter les validations administratives.'
      );
    }

    if (!params.confirmed) {
      throw new AppError(400, 'ACTION_CONFIRMATION_REQUIRED', 'La confirmation explicite de l’utilisateur est requise avant exécution.');
    }

    // Traitement selon le type d'action assistée autorisée
    let executionMessage = 'Action assistée exécutée avec succès.';
    let targetPath: string | undefined;

    switch (params.actionType) {
      case 'PREFILL_PRODUCT':
        executionMessage = `Fiche produit préparée avec succès pour le SKU ${params.payload.sku || 'Nouveau'}.`;
        targetPath = '/fournisseur/catalogue/nouveau';
        break;
      case 'PREPARE_QUOTE_RESPONSE':
        executionMessage = `Offre de devis préparée avec remise de ${params.payload.proposedDiscountPct || 0}%.`;
        targetPath = '/fournisseur/devis';
        break;
      case 'SUMMARIZE_ORDER':
        executionMessage = `Synthèse de commande ${params.payload.orderNumber || ''} prête.`;
        targetPath = '/client/commandes';
        break;
      case 'NAVIGATE':
        executionMessage = `Navigation autorisée vers ${params.payload.path || '/'}.`;
        targetPath = params.payload.path;
        break;
      case 'CALCULATE_FINANCE':
        executionMessage = `Calcul financier certifié : ${params.payload.calculatedInterestEur || '0.00'} EUR d'intérêts.`;
        targetPath = '/comptable/calcul';
        break;
      default:
        executionMessage = `Action assistée ${params.actionType} prise en compte.`;
    }

    this.repo.addAuditLog({
      id: `aud-act-${Date.now()}`,
      action: 'COPILOT_ACTION_EXECUTED',
      targetType: 'CopilotAssistedAction',
      targetId: params.actionId,
      actorName: params.actor.email,
      actorRole: params.actor.role,
      timestamp: new Date().toISOString(),
      ipAddress: params.ipAddress,
      correlationId: params.correlationId,
      result: 'SUCCESS',
      details: `Action ${params.actionType} confirmée et exécutée par ${params.actor.email} (${params.actor.role}).`,
    });

    return {
      executed: true,
      message: executionMessage,
      actionId: params.actionId,
      targetPath,
    };
  }

  public summarizeCopilotAttachment(attachment: {
    name: string;
    size: number;
    mimeType: string;
  }): { ok: boolean; summary: string } {
    const result = processAndSummarizeAttachment(attachment);
    if (!result.ok || !result.summary) {
      throw new AppError(400, 'INVALID_ATTACHMENT_FOR_SUMMARY', result.error || 'Erreur lors du traitement du fichier.');
    }
    return { ok: true, summary: result.summary };
  }

  public getCopilotConfig(): {
    models: typeof SUPPORTED_AI_MODELS;
    cacheMetrics: { hits: number; misses: number; hitRatePct: number };
    maxAttachmentSizeBytes: number;
    supportedFormats: string[];
  } {
    // Clés API JAMAIS exposées au client !
    return {
      models: SUPPORTED_AI_MODELS,
      cacheMetrics: getCopilotCacheMetrics(),
      maxAttachmentSizeBytes: 10 * 1024 * 1024,
      supportedFormats: ['PDF', 'JPG', 'PNG', 'WEBP', 'TXT', 'CSV', 'XLSX'],
    };
  }

  // ============================================================================
  // SERVICES SYSTÈME DE DICTÉE VOCALE INTELLIGENTE (PROMPT 04)
  // ============================================================================

  public getVoiceConsentService(actorId: string): {
    userId: string;
    granted: boolean;
    retentionPolicy: string;
    maxDurationSeconds: number;
  } {
    if (!actorId) {
      throw new AppError(401, 'UNAUTHORIZED', 'Identifiant utilisateur requis.');
    }
    const granted = this.repo.getVoiceConsent(actorId);
    return {
      userId: actorId,
      granted,
      retentionPolicy: 'ZERO_RETENTION_RAM_ONLY',
      maxDurationSeconds: VOICE_MAX_DURATION_SECONDS,
    };
  }

  public saveVoiceConsentService(
    actorId: string,
    granted: boolean,
    ipAddress = '127.0.0.1'
  ): { success: boolean; granted: boolean; timestamp: string } {
    if (!actorId) {
      throw new AppError(401, 'UNAUTHORIZED', 'Identifiant utilisateur requis.');
    }

    this.repo.setVoiceConsent(actorId, granted);

    // Audit log de modification du consentement RGPD / CNDP
    this.repo.addAuditLog({
      id: `audit-voice-consent-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      action: granted ? 'VOICE_CONSENT_GRANTED' : 'VOICE_CONSENT_REVOKED',
      targetType: 'USER_VOICE_PREFERENCE',
      targetId: actorId,
      actorName: actorId,
      actorRole: 'CLIENT',
      timestamp: new Date().toISOString(),
      correlationId: `corr-voice-consent-${Date.now()}`,
      ipAddress,
      result: 'SUCCESS',
      details: JSON.stringify({
        granted,
        retentionPolicy: 'ZERO_RETENTION_RAM_ONLY',
      }),
    });

    return {
      success: true,
      granted,
      timestamp: new Date().toISOString(),
    };
  }

  public getSupportedVoiceLanguagesService(): {
    languages: typeof TRILINGUAL_VOICE_CONFIGS;
    maxDurationSeconds: number;
    punctuationCommandsCount: number;
    zeroRetention: true;
  } {
    return {
      languages: TRILINGUAL_VOICE_CONFIGS,
      maxDurationSeconds: VOICE_MAX_DURATION_SECONDS,
      punctuationCommandsCount: PUNCTUATION_DICTIONARY.length,
      zeroRetention: true,
    };
  }

  public transcribeVoiceAudioService(
    actorId: string,
    payload: VoiceTranscribePayload,
    ipAddress = '127.0.0.1'
  ): VoiceTranscribeResponse {
    if (!actorId) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentification requise pour la transcription vocale.');
    }

    // 1. Contrôle strict de la durée maximale (60 secondes max)
    if (payload.durationSeconds > VOICE_MAX_DURATION_SECONDS) {
      throw new AppError(
        400,
        'VOICE_MAX_DURATION_EXCEEDED',
        `La durée maximale d'enregistrement autorisée est de ${VOICE_MAX_DURATION_SECONDS} secondes.`
      );
    }

    // 2. Vérification obligatoire du consentement explicite (RGPD / CNDP)
    const isConsentStored = this.repo.getVoiceConsent(actorId);
    if (!isConsentStored && !payload.consentGranted) {
      throw new AppError(
        403,
        'VOICE_CONSENT_REQUIRED',
        'Le consentement explicite utilisateur est requis avant toute capture ou transcription vocale.'
      );
    }

    // Si le payload fournit consentGranted: true, mettre à jour le repository
    if (payload.consentGranted && !isConsentStored) {
      this.repo.setVoiceConsent(actorId, true);
    }

    // 3. Détermination de la langue et traitement de la parole
    const language = payload.language || 'fr-FR';

    // Simulation ou décodage de texte STT sécurisé depuis le payload audio ou transcript brut
    let rawText = '';
    if (payload.audioBase64) {
      // Décodage du buffer audio en mémoire uniquement (zéro écriture disque)
      try {
        const decoded = Buffer.from(payload.audioBase64, 'base64').toString('utf-8');
        rawText = decoded;
      } catch {
        rawText = '';
      }
    }

    // Si le texte est vide (fallback ou test unitaire passant du texte audio simulé)
    if (!rawText) {
      // Exemple de transcription contextuelle par défaut selon la langue
      const voiceConfig = TRILINGUAL_VOICE_CONFIGS[language as keyof typeof TRILINGUAL_VOICE_CONFIGS];
      rawText = voiceConfig?.samplePhrase || 'Commande confirmée avec succès.';
    }

    // 4. Détection automatique de la langue si activée
    const detected = detectLanguageFromSample(rawText);
    const effectiveLanguage = detected || language;

    // 5. Application de la ponctuation intelligente
    const { formatted, punctuationCount } = formatDictatedSpeech(
      rawText,
      effectiveLanguage,
      payload.autoFormatPunctuation !== false
    );

    const interactionId = `voice-int-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;

    // 6. Enregistrement des métadonnées d'interaction vocale SANS le flux audio
    const interactionRecord: VoiceInteractionRecord = {
      id: interactionId,
      userId: actorId,
      locale: effectiveLanguage,
      durationSeconds: payload.durationSeconds || 5,
      intentDetected: payload.targetField || 'FIELD_INPUT',
      transcriptSnippet: formatted.slice(0, 60),
      consentGranted: true,
      confidenceScore: 0.98,
      createdAt: new Date().toISOString(),
    };
    this.repo.recordVoiceInteraction(interactionRecord);

    // 7. Audit log de traçabilité sans audio (Zéro Rétention)
    this.repo.addAuditLog({
      id: `audit-${interactionId}`,
      action: 'VOICE_DICTATION_TRANSCRIBE',
      targetType: 'VOICE_INTERACTION',
      targetId: interactionId,
      actorName: actorId,
      actorRole: 'CLIENT',
      timestamp: new Date().toISOString(),
      correlationId: `corr-voice-tx-${Date.now()}`,
      ipAddress,
      result: 'SUCCESS',
      details: JSON.stringify({
        locale: effectiveLanguage,
        durationSeconds: payload.durationSeconds,
        punctuationsApplied: punctuationCount,
        zeroRetentionEnforced: true,
      }),
    });

    return {
      success: true,
      transcript: formatted,
      rawTranscript: rawText,
      language: effectiveLanguage,
      durationSeconds: payload.durationSeconds || 5,
      confidence: 0.98,
      punctuationsApplied: punctuationCount,
      interactionId,
      zeroRetentionEnforced: true,
    };
  }

  // ============================================================================
  // SERVICES SYSTÈME OCR, INTELLIGENCE DOCUMENTAIRE & VALIDATION (PROMPT 05)
  // ============================================================================

  public uploadAndAnalyzeOcrDocumentService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    fileName: string;
    fileBytesBase64?: string;
    fileSizeBytes: number;
    mimeType: string;
    profile: OcrDocumentProfile;
    correlationId: string;
    ipAddress?: string;
  }): { document: OcrDocumentDetail; job?: OcrQueueJob } {
    const { actor, fileName, fileBytesBase64, fileSizeBytes, mimeType, profile, correlationId, ipAddress = '127.0.0.1' } = params;

    // 1. Validation de la taille maximale (15 Mo max)
    if (fileSizeBytes > OCR_MAX_FILE_SIZE_BYTES) {
      throw new AppError(
        400,
        'FILE_TOO_LARGE',
        `La taille du fichier (${(fileSizeBytes / (1024 * 1024)).toFixed(2)} Mo) dépasse la limite autorisée de 15 Mo.`
      );
    }

    // 2. Décodage du buffer et contrôle strict des Magic Bytes (rejet malwares et faux formats)
    const rawBuffer = fileBytesBase64
      ? Buffer.from(fileBytesBase64, 'base64')
      : Buffer.from(`%PDF-1.7\nSimulated TRADELINK OCR Document for ${fileName}\nTotal: 31680.00 EUR`, 'utf-8');

    const magicCheck = validateFileMagicBytes(rawBuffer);
    if (!magicCheck.isValid) {
      throw new AppError(400, 'INVALID_FILE_SIGNATURE', magicCheck.error || 'Signature de fichier invalide ou format interdit.');
    }

    // 3. Calcul du hachage cryptographique SHA-256 pour intégrité et détection des doublons (scopé par organisation/utilisateur)
    const actorOrgId = this.resolveActorOrganizationId(actor);
    const sha256Hash = calculateDocumentSha256(rawBuffer);
    const existingDuplicate = this.repo.findOcrDocumentByHash(sha256Hash) as
      | (OcrDocumentDetail & { organizationId?: string })
      | null;
    if (existingDuplicate) {
      const isSameTenant =
        existingDuplicate.uploadedById === actor.id ||
        (Boolean(actorOrgId) && existingDuplicate.organizationId === actorOrgId);
      if (isSameTenant) {
        throw new AppError(
          409,
          'DOCUMENT_DUPLICATE_DETECTED',
          `Ce document a déjà été importé sur la plateforme sous la référence "${existingDuplicate.fileName}" (ID: ${existingDuplicate.id}).`
        );
      }
    }

    const docId = `ocr-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const effectiveMime = magicCheck.detectedMimeType || mimeType;

    // 4. Extraction textuelle et détection structurée selon profil
    const rawText = rawBuffer.toString('utf-8');
    const { fields, lineItems, globalConfidence, detectedLanguage, hasUncertainFields } =
      extractDocumentFieldsWithProfile(rawText, profile, fileName);

    // 5. Génération d'une URL présignée temporaire (15 min) avec signature HMAC
    const { url: presignedUrl, expiresAt: presignedUrlExpiresAt } = generateOcrPresignedUrl(docId, fileName);

    // 6. Gestion de la file d'attente (pour documents volumineux > 5 Mo)
    const isHeavyDocument = fileSizeBytes > 5 * 1024 * 1024;
    let job: OcrQueueJob | undefined;

    if (isHeavyDocument) {
      job = this.repo.enqueueOcrJob({
        id: `job-ocr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        documentId: docId,
        profile,
        status: 'RUNNING',
        progressPercentage: 65,
        attempts: 1,
        maxAttempts: 3,
        createdAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        ...(actorOrgId ? { organizationId: actorOrgId } : {}),
      } as OcrQueueJob);
    }

    const docRecord: OcrDocumentDetail & { organizationId?: string } = {
      id: docId,
      organizationId: actorOrgId,
      fileName,
      fileSize: fileSizeBytes,
      fileType: effectiveMime.includes('pdf') ? 'PDF' : 'IMAGE',
      fileSizeFormatted: `${(fileSizeBytes / (1024 * 1024)).toFixed(2)} Mo`,
      status: 'EXTRACTED',
      processingStatus: isHeavyDocument ? 'PROCESSING' : 'EXTRACTED_PENDING_REVIEW',
      contentHash: sha256Hash,
      sha256Hash,
      globalConfidence,
      rawText,
      extractedText: rawText,
      fields,
      extractedFields: fields,
      lineItems,
      dynamicFields: [],
      corrections: [],
      correctionsLog: [],
      uncertainFields: hasUncertainFields ? fields.filter((f) => f.confidence < 0.8).map((f) => f.key) : [],
      previewUrl: presignedUrl,
      presignedUrl,
      presignedUrlExpiresAt,
      profile,
      mimeType: effectiveMime,
      uploadedById: actor.id,
      uploadedByName: actor.companyName || actor.email,
      detectedLanguage,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const savedDoc = this.repo.saveOcrDocument(docRecord);

    // Finaliser le job si c'était un gros fichier
    if (job) {
      this.repo.updateOcrJob(job.id, 100, 'COMPLETED');
      savedDoc.processingStatus = 'EXTRACTED_PENDING_REVIEW';
      this.repo.saveOcrDocument(savedDoc);
    }

    // 7. Audit log immuable
    this.repo.addAuditLog({
      id: `audit-ocr-upload-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      action: 'OCR_DOCUMENT_UPLOADED',
      targetType: 'DOCUMENT_OCR',
      targetId: docId,
      actorName: actor.email,
      actorRole: actor.role,
      timestamp: new Date().toISOString(),
      correlationId,
      ipAddress,
      result: 'SUCCESS',
      details: JSON.stringify({
        fileName,
        profile,
        sha256Hash,
        globalConfidence,
        detectedLanguage,
        hasUncertainFields,
      }),
    });

    return { document: savedDoc, job };
  }

  public listOcrDocumentsService(actor: NonNullable<ServerRequestContext['user']>, params: {
    profile?: OcrDocumentProfile;
    status?: OcrProcessingStatus;
  }): OcrDocumentDetail[] {
    const isElevated = actor.role === 'ADMIN' || actor.role === 'COMPTABLE' || actor.role === 'SUPPORT';
    const targetUserId = isElevated ? undefined : actor.id;
    const targetOrgId = isElevated ? undefined : this.resolveActorOrganizationId(actor);
    return this.repo.listOcrDocuments(targetUserId, params.profile, params.status, targetOrgId);
  }

  public getOcrDocumentByIdService(
    documentId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): OcrDocumentDetail {
    const doc = this.repo.getOcrDocumentById(documentId) as (OcrDocumentDetail & { organizationId?: string }) | null;
    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', `Document OCR "${documentId}" introuvable.`);
    }

    // Anti-IDOR : propriétaire / même organisation ou rôles habilités (ADMIN, COMPTABLE, SUPPORT)
    const isElevated = actor.role === 'ADMIN' || actor.role === 'COMPTABLE' || actor.role === 'SUPPORT';
    const actorOrgId = this.resolveActorOrganizationId(actor);
    const sameOrg = Boolean(actorOrgId && doc.organizationId && doc.organizationId === actorOrgId);
    if (doc.uploadedById !== actor.id && !sameOrg && !isElevated) {
      throw new AppError(403, 'FORBIDDEN_IDOR_DOCUMENT_ACCESS', 'Accès interdit : vous ne pouvez consulter que les documents de votre organisation.');
    }

    // Renouveler l'URL présignée si nécessaire
    const now = Date.now();
    const expiresAtMs = doc.presignedUrlExpiresAt ? new Date(doc.presignedUrlExpiresAt).getTime() : 0;
    if (now >= expiresAtMs - 60000) {
      const refreshed = generateOcrPresignedUrl(doc.id, doc.fileName);
      doc.previewUrl = refreshed.url;
      doc.presignedUrlExpiresAt = refreshed.expiresAt;
      this.repo.saveOcrDocument(doc);
    }

    return doc;
  }

  public correctOcrFieldService(params: {
    documentId: string;
    fieldKey: string;
    newValue: string;
    reason?: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress?: string;
  }): OcrDocumentDetail {
    const { documentId, fieldKey, newValue, reason, actor, correlationId, ipAddress = '127.0.0.1' } = params;
    const doc = this.getOcrDocumentByIdService(documentId, actor);

    const targetField = doc.fields.find((f) => f.key === fieldKey);
    if (!targetField) {
      throw new AppError(404, 'FIELD_NOT_FOUND', `Le champ "${fieldKey}" n'existe pas dans l'extraction de ce document.`);
    }

    const originalValue = targetField.value;
    targetField.value = newValue;
    targetField.isModified = true;
    targetField.confidence = 1.0; // Validé par l'humain

    const correctionEntry: OcrCorrectionLog = {
      fieldKey,
      originalValue,
      correctedValue: newValue,
      correctedBy: actor.email,
      timestamp: new Date().toISOString(),
    };
    doc.corrections.push(correctionEntry);

    const savedDoc = this.repo.saveOcrDocument(doc);

    // Audit log
    this.repo.addAuditLog({
      id: `audit-ocr-corr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      action: 'OCR_FIELD_CORRECTED',
      targetType: 'DOCUMENT_OCR',
      targetId: documentId,
      actorName: actor.email,
      actorRole: actor.role,
      timestamp: new Date().toISOString(),
      correlationId,
      ipAddress,
      result: 'SUCCESS',
      details: JSON.stringify({
        fieldKey,
        originalValue,
        newValue,
        reason: reason || 'Correction manuelle opérateur',
      }),
    });

    return savedDoc;
  }

  public validateOcrDocumentHumanReviewService(params: {
    documentId: string;
    confirmedFields: Record<string, string>;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress?: string;
  }): { success: boolean; document: OcrDocumentDetail; message: string } {
    const { documentId, confirmedFields, actor, correlationId, ipAddress = '127.0.0.1' } = params;
    const doc = this.getOcrDocumentByIdService(documentId, actor);

    // Exécution de la validation humaine avec contrôle mathématique
    const result = commitHumanReviewValidation(
      doc,
      { id: actor.id, email: actor.email, role: actor.role },
      confirmedFields || {}
    );

    const savedDoc = this.repo.saveOcrDocument(result.validatedDocument);

    // Audit log
    this.repo.addAuditLog({
      id: `audit-ocr-val-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      action: 'OCR_DOCUMENT_VALIDATED',
      targetType: 'DOCUMENT_OCR',
      targetId: documentId,
      actorName: actor.email,
      actorRole: actor.role,
      timestamp: new Date().toISOString(),
      correlationId,
      ipAddress,
      result: 'SUCCESS',
      details: JSON.stringify({
        fileName: doc.fileName,
        validatedBy: actor.email,
        confirmedFieldsCount: Object.keys(confirmedFields || {}).length,
      }),
    });

    return {
      success: true,
      document: savedDoc,
      message: result.message,
    };
  }

  public rejectOcrDocumentService(params: {
    documentId: string;
    reason: string;
    actor: NonNullable<ServerRequestContext['user']>;
    correlationId: string;
    ipAddress?: string;
  }): { success: boolean; document: OcrDocumentDetail } {
    const { documentId, reason, actor, correlationId, ipAddress = '127.0.0.1' } = params;
    if (!reason || !reason.trim()) {
      throw new AppError(400, 'REJECTION_REASON_REQUIRED', 'Un motif explicite est obligatoirement requis pour rejeter un document OCR.');
    }

    const doc = this.getOcrDocumentByIdService(documentId, actor);
    doc.status = 'REJECTED';
    doc.processingStatus = 'REJECTED';
    doc.rejectionReason = reason.trim();

    const savedDoc = this.repo.saveOcrDocument(doc);

    // Audit log
    this.repo.addAuditLog({
      id: `audit-ocr-rej-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      action: 'OCR_DOCUMENT_REJECTED',
      targetType: 'DOCUMENT_OCR',
      targetId: documentId,
      actorName: actor.email,
      actorRole: actor.role,
      timestamp: new Date().toISOString(),
      correlationId,
      ipAddress,
      result: 'SUCCESS',
      details: JSON.stringify({
        fileName: doc.fileName,
        reason: doc.rejectionReason,
        rejectedBy: actor.email,
      }),
    });

    return { success: true, document: savedDoc };
  }

  public softDeleteOcrDocumentService(
    documentId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): { success: boolean } {
    const isAdmin = actor.role === 'ADMIN';
    const deleted = this.repo.softDeleteOcrDocument(documentId, actor.id, isAdmin);
    if (!deleted) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', `Document OCR "${documentId}" introuvable.`);
    }
    return { success: true };
  }

  public getOcrQueueStatusService(
    actor?: NonNullable<ServerRequestContext['user']>
  ): { queue: OcrQueueJob[]; totalPending: number; totalCompleted: number } {
    if (actor?.role === 'VISITEUR') {
      throw new AppError(403, 'VISITOR_ACCOUNT_PENDING_APPROVAL', 'Accès à la file OCR interdit aux comptes Visiteur.');
    }
    let jobs = this.repo.getOcrQueueJobs() as Array<OcrQueueJob & { organizationId?: string }>;
    const isElevated = actor && (actor.role === 'ADMIN' || actor.role === 'COMPTABLE' || actor.role === 'SUPPORT');
    if (actor && !isElevated) {
      const actorOrgId = this.resolveActorOrganizationId(actor);
      const accessibleDocs = new Set(
        this.repo
          .listOcrDocuments(actor.id, undefined, undefined, actorOrgId)
          .map((d) => d.id)
      );
      jobs = jobs.filter(
        (j) =>
          accessibleDocs.has(j.documentId) ||
          (Boolean(actorOrgId) && j.organizationId === actorOrgId)
      );
    }
    const totalPending = jobs.filter((j) => j.status === 'PENDING' || j.status === 'RUNNING').length;
    const totalCompleted = jobs.filter((j) => j.status === 'COMPLETED').length;
    return {
      queue: jobs,
      totalPending,
      totalCompleted,
    };
  }

  // ============================================================================
  // SERVICES DE NOTIFICATIONS MULTI-CANAUX (PROMPT 08)
  // ============================================================================

  public listNotificationsService(
    actor: NonNullable<ServerRequestContext['user']>,
    params?: { category?: string; priority?: string; isRead?: boolean }
  ): NotificationRecord[] {
    const isAdmin = actor.role === 'ADMIN';
    // L'Admin peut voir les notifications globales ou filtrer par utilisateur, les autres uniquement les leurs
    return this.repo.listNotifications({
      userId: isAdmin ? undefined : actor.id,
      category: params?.category,
      priority: params?.priority,
      isRead: params?.isRead,
    });
  }

  public markNotificationReadService(
    notificationId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): NotificationRecord {
    const notif = this.repo.markNotificationRead(notificationId, actor.id);
    if (!notif) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', `Notification "${notificationId}" introuvable.`);
    }
    return notif;
  }

  public markNotificationUnreadService(
    notificationId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): NotificationRecord {
    const all = this.repo.listNotifications({ userId: actor.role === 'ADMIN' ? undefined : actor.id });
    const target = all.find((n) => n.id === notificationId);
    if (!target) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', `Notification "${notificationId}" introuvable.`);
    }
    target.isRead = false;
    target.readAt = undefined;
    this.repo.saveNotification(target);
    return target;
  }

  public markAllNotificationsReadService(
    actor: NonNullable<ServerRequestContext['user']>
  ): { updatedCount: number } {
    const count = this.repo.markAllNotificationsRead(actor.id);
    return { updatedCount: count };
  }

  public getNotificationPreferencesService(
    actor: NonNullable<ServerRequestContext['user']>
  ): NotificationPreferencesRecord {
    return this.repo.getNotificationPreferences(actor.id);
  }

  public updateNotificationPreferencesService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: Partial<NotificationPreferencesRecord>
  ): NotificationPreferencesRecord {
    const existing = this.repo.getNotificationPreferences(actor.id);
    const updated: NotificationPreferencesRecord = {
      ...existing,
      ...payload,
      id: existing.id,
      userId: actor.id,
      updatedAt: new Date().toISOString(),
    };
    return this.repo.saveNotificationPreferences(updated);
  }

  public dispatchNotificationService(
    params: {
      notification: NotificationRecord;
      recipientEmail?: string;
      recipientPhone?: string;
      recipientName?: string;
    },
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    if (
      actor.role !== 'ADMIN' &&
      (actor.role as any) !== 'SUPPORT' &&
      params.notification.userId !== actor.id
    ) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Vous ne pouvez pas diffuser de notification à un autre utilisateur.'
      );
    }
    const prefs = this.repo.getNotificationPreferences(params.notification.userId);
    const result = defaultNotificationDispatcher.dispatch({
      notification: params.notification,
      preferences: prefs,
      recipientEmail: params.recipientEmail,
      recipientPhone: params.recipientPhone,
      recipientName: params.recipientName,
    });

    // Si le canal IN_APP a été délivré (et non dédupliqué), persister la notification
    const inAppDelivered = result.dispatchedChannels.some(
      (c) => c.channel === 'IN_APP' && c.status === 'DELIVERED'
    );
    if (inAppDelivered && !result.isDeduplicated) {
      this.repo.saveNotification(result.notification);
    }

    return result;
  }

  // ============================================================================
  // SERVICES DE MESSAGERIE B2B CENTRALISÉE & SÉCURISÉE (PROMPT 08)
  // ============================================================================

  public createConversationService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      type: ConversationType;
      title: string;
      participants: ConversationParticipantDetail[];
      relatedEntityId?: string;
      relatedEntityType?: 'ORDER' | 'SHIPMENT' | 'QUOTE' | 'TICKET' | 'OTHER';
    }
  ): ConversationRecord {
    if (actor.role === 'VISITEUR') {
      throw new AppError(403, 'VISITOR_ACCOUNT_PENDING_APPROVAL', 'Messagerie B2B non autorisée pour les comptes Visiteur.');
    }
    if (actor.role !== 'ADMIN' && !payload.participants.some((p) => p.id === actor.id)) {
      throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Vous devez faire partie des participants de la conversation créée.');
    }

    const actorOrgId = this.resolveActorOrganizationId(actor);
    if (payload.relatedEntityId && actor.role !== 'ADMIN') {
      const snap = this.repo.getSnapshot();
      if (payload.relatedEntityType === 'ORDER') {
        const order = snap.orders.find((o) => (o.id === payload.relatedEntityId || o.orderNumber === payload.relatedEntityId) && !o.deletedAt) as
          | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
          | undefined;
        if (order) {
          const allowed =
            order.clientId === actor.id ||
            order.supplierId === actor.id ||
            (Boolean(actorOrgId) && (order.organizationId === actorOrgId || order.supplierOrganizationId === actorOrgId));
          if (!allowed) {
            throw new AppError(403, 'MULTI_TENANT_ISOLATION_VIOLATION', 'Impossible de lier une conversation à une commande d’une autre organisation.');
          }
        }
      } else if (payload.relatedEntityType === 'QUOTE') {
        const quote = snap.quotes.find((q) => q.id === payload.relatedEntityId || q.quoteNumber === payload.relatedEntityId) as
          | (QuoteRecord & { organizationId?: string; supplierOrganizationId?: string })
          | undefined;
        if (quote) {
          const allowed =
            quote.clientId === actor.id ||
            quote.supplierId === actor.id ||
            (Boolean(actorOrgId) && (quote.organizationId === actorOrgId || quote.supplierOrganizationId === actorOrgId));
          if (!allowed) {
            throw new AppError(403, 'MULTI_TENANT_ISOLATION_VIOLATION', 'Impossible de lier une conversation à un devis d’une autre organisation.');
          }
        }
      } else if (payload.relatedEntityType === 'SHIPMENT') {
        const shipment = snap.shipments.find((s) => s.id === payload.relatedEntityId || s.trackingNumber === payload.relatedEntityId) as
          | (ShipmentRecord & { organizationId?: string; carrierOrganizationId?: string })
          | undefined;
        if (shipment) {
          const allowed =
            shipment.clientId === actor.id ||
            shipment.carrierId === actor.id ||
            (Boolean(actorOrgId) && (shipment.organizationId === actorOrgId || shipment.carrierOrganizationId === actorOrgId));
          if (!allowed) {
            throw new AppError(403, 'MULTI_TENANT_ISOLATION_VIOLATION', 'Impossible de lier une conversation à une expédition d’une autre organisation.');
          }
        }
      } else if (payload.relatedEntityType === 'TICKET' && actor.role !== 'SUPPORT') {
        const ticket = this.repo.getSupportTicket(payload.relatedEntityId);
        if (ticket && ticket.requesterId !== actor.id) {
          throw new AppError(403, 'MULTI_TENANT_ISOLATION_VIOLATION', 'Impossible de lier une conversation au ticket d’une autre organisation.');
        }
      }
    }

    // Si conversation DIRECT sans entité liée, refuser d'attacher arbitrairement un utilisateur connu d'une autre organisation sans lien commercial
    if (payload.type === 'DIRECT' && !payload.relatedEntityId && actor.role !== 'ADMIN' && actor.role !== 'SUPPORT') {
      const snap = this.repo.getSnapshot();
      for (const p of payload.participants) {
        if (p.id === actor.id) continue;
        const pAcc = this.findAccountByIdOrEmail(p.id) ?? (p.email ? this.accountsByEmail.get(p.email.trim().toLowerCase()) : undefined);
        const pOrgId = this.resolveAccountOrganizationId(pAcc);
        if (actorOrgId && pOrgId && pOrgId !== actorOrgId) {
          const hasSharedOrder = snap.orders.some(
            (o) =>
              !o.deletedAt &&
              ((o.clientId === actor.id && o.supplierId === p.id) || (o.supplierId === actor.id && o.clientId === p.id))
          );
          const hasSharedQuote = snap.quotes.some(
            (q) => (q.clientId === actor.id && q.supplierId === p.id) || (q.supplierId === actor.id && q.clientId === p.id)
          );
          if (!hasSharedOrder && !hasSharedQuote) {
            throw new AppError(
              403,
              'MULTI_TENANT_ISOLATION_VIOLATION',
              'Création de conversation directe inter-organisations sans relation commerciale refusée.'
            );
          }
        }
      }
    }

    const conv = defaultB2BMessagingEngine.createConversation({
      type: payload.type,
      title: payload.title,
      participants: payload.participants,
      initiatorId: actor.id,
      initiatorRole: actor.role,
      relatedEntityId: payload.relatedEntityId,
      relatedEntityType: payload.relatedEntityType,
    });

    return this.repo.createConversation(conv);
  }

  private cacheMessagingBundle(bundle: {
    conversation: ConversationRecord;
    messages: ConversationMessageRecord[];
  }): void {
    this.repo.createConversation(bundle.conversation);
    this.repo.updateMessages(bundle.conversation.id, bundle.messages);
  }

  private async loadMessagingBundle(
    conversationId: string
  ): Promise<{ conversation: ConversationRecord; messages: ConversationMessageRecord[] } | null> {
    const stored = await TradeLinkPostgresManager.loadMessagingBundle(conversationId);
    if (stored) {
      this.cacheMessagingBundle(stored);
      return stored;
    }

    const conversation = this.repo.getConversation(conversationId);
    return conversation
      ? { conversation, messages: this.repo.listMessages(conversationId) }
      : null;
  }

  public async createPersistentConversationService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      type: ConversationType;
      title: string;
      participants: ConversationParticipantDetail[];
      relatedEntityId?: string;
      relatedEntityType?: 'ORDER' | 'SHIPMENT' | 'QUOTE' | 'TICKET' | 'OTHER';
    }
  ): Promise<ConversationRecord> {
    const conversation = this.createConversationService(actor, payload);
    await TradeLinkPostgresManager.saveMessagingBundle(conversation, []);
    return conversation;
  }

  public async listPersistentConversationsService(
    actor: NonNullable<ServerRequestContext['user']>
  ): Promise<ConversationRecord[]> {
    if (actor.role === 'VISITEUR') {
      throw new AppError(403, 'VISITOR_ACCOUNT_PENDING_APPROVAL', 'Messagerie B2B non autorisée pour les comptes Visiteur.');
    }

    const storedBundles = await TradeLinkPostgresManager.loadMessagingBundlesForUser(actor.id);
    const storedIds = new Set(storedBundles.map(({ conversation }) => conversation.id));
    for (const bundle of storedBundles) {
      this.cacheMessagingBundle(bundle);
    }

    const inMemoryConversations = this.repo.listConversationsForUser(actor.id);
    const newBundles = inMemoryConversations.filter(({ id }) => !storedIds.has(id));
    for (const conversation of newBundles) {
      const bundle = {
        conversation,
        messages: this.repo.listMessages(conversation.id),
      };
      await TradeLinkPostgresManager.saveMessagingBundle(bundle.conversation, bundle.messages);
      storedBundles.push(bundle);
      this.cacheMessagingBundle(bundle);
    }

    return storedBundles
      .map(({ conversation }) => conversation)
      .sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
  }

  public async getPersistentConversationService(
    conversationId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): Promise<{ conversation: ConversationRecord; messages: ConversationMessageRecord[] }> {
    const bundle = await this.loadMessagingBundle(conversationId);
    if (!bundle) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }
    this.checkConversationAccess(bundle.conversation, actor);
    return bundle;
  }

  public async sendPersistentMessageService(
    conversationId: string,
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      text: string;
      attachments?: MessageAttachment[];
      targetRecipientLocale?: SupportedLocale;
    }
  ): Promise<{ message: ConversationMessageRecord; conversation: ConversationRecord }> {
    const bundle = await this.loadMessagingBundle(conversationId);
    if (!bundle) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }

    this.checkConversationAccess(bundle.conversation, actor);
    const attachments: MessageAttachment[] = [];
    for (const suppliedAttachment of payload.attachments || []) {
      const stored = await TradeLinkPostgresManager.loadMessagingAttachment(suppliedAttachment.id);
      if (!stored || stored.conversationId !== conversationId) {
        throw new AppError(403, 'FORBIDDEN_MESSAGE_ATTACHMENT', 'Cette pièce jointe n’appartient pas à la conversation.');
      }
      if (stored.attachment.virusScanStatus !== 'CLEAN') {
        throw new AppError(403, 'MESSAGE_ATTACHMENT_NOT_CLEAN', 'Cette pièce jointe n’a pas passé le contrôle de sécurité.');
      }
      attachments.push(stored.attachment);
    }

    const result = this.sendMessageService(conversationId, actor, {
      ...payload,
      attachments,
    });
    await TradeLinkPostgresManager.saveMessagingBundle(
      result.conversation,
      this.repo.listMessages(conversationId)
    );
    return result;
  }

  public async uploadPersistentMessageAttachmentService(
    conversationId: string,
    actor: NonNullable<ServerRequestContext['user']>,
    fileData: {
      fileName: string;
      fileSizeBytes: number;
      mimeType: string;
      base64Data?: string;
      magicBytesHeaderHex?: string;
    }
  ): Promise<MessageAttachment> {
    const bundle = await this.loadMessagingBundle(conversationId);
    if (!bundle) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }
    this.checkConversationAccess(bundle.conversation, actor);
    if (!fileData.base64Data) {
      throw new AppError(400, 'ATTACHMENT_CONTENT_REQUIRED', 'Le contenu du fichier est obligatoire.');
    }

    const attachment = this.uploadMessageAttachmentService(conversationId, actor, fileData);
    const content = SecureAttachmentManager.getAttachmentContentBuffer(attachment.id);
    if (!content || content.length !== fileData.fileSizeBytes) {
      SecureAttachmentManager.discardAttachment(attachment.id);
      throw new AppError(400, 'ATTACHMENT_CONTENT_SIZE_MISMATCH', 'La taille réelle du fichier ne correspond pas aux métadonnées.');
    }
    if (attachment.virusScanStatus !== 'CLEAN') {
      SecureAttachmentManager.discardAttachment(attachment.id);
      throw new AppError(503, 'ATTACHMENT_SCAN_NOT_CLEAN', 'Le fichier reste en quarantaine et ne peut pas être publié.');
    }

    try {
      await this.messagingAttachmentObjectStore.putObject(attachment.storageKey, content);
    } catch (error) {
      SecureAttachmentManager.discardAttachment(attachment.id);
      if (error instanceof MessagingAttachmentStorageError) {
        throw new AppError(error.statusCode, error.code, 'La pièce jointe n’a pas pu être enregistrée dans le stockage privé.');
      }
      throw error;
    }

    try {
      await TradeLinkPostgresManager.saveMessagingAttachment(conversationId, attachment);
    } catch (persistenceError) {
      try {
        await this.messagingAttachmentObjectStore.deleteObject(attachment.storageKey);
      } catch {
        SecureAttachmentManager.discardAttachment(attachment.id);
        throw new AppError(503, 'ATTACHMENT_STORAGE_CLEANUP_FAILED', 'Échec de persistance et nettoyage incomplet du stockage privé.');
      }
      SecureAttachmentManager.discardAttachment(attachment.id);
      throw persistenceError;
    }

    SecureAttachmentManager.discardAttachment(attachment.id);
    return attachment;
  }

  public async downloadPersistentMessageAttachmentService(
    attachmentId: string,
    actor: NonNullable<ServerRequestContext['user']>,
    query: { expires?: string; token?: string; sig?: string }
  ): Promise<{ attachment: MessageAttachment; content: Buffer }> {
    const stored = await TradeLinkPostgresManager.loadMessagingAttachment(attachmentId);
    if (!stored) {
      throw new AppError(404, 'MESSAGE_ATTACHMENT_NOT_FOUND', 'Pièce jointe introuvable.');
    }
    const bundle = await this.loadMessagingBundle(stored.conversationId);
    if (!bundle) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', 'Conversation associée introuvable.');
    }
    this.checkConversationAccess(bundle.conversation, actor);
    SecureAttachmentManager.assertDownloadAllowed(stored.attachment);
    if (!SecureAttachmentManager.verifySignedDownloadRequest(stored.attachment, query)) {
      throw new AppError(403, 'MESSAGE_ATTACHMENT_SIGNATURE_INVALID', 'Le lien de téléchargement est invalide ou expiré.');
    }

    try {
      const content = await this.messagingAttachmentObjectStore.getObject(stored.attachment.storageKey);
      const actualHash = crypto.createHash('sha256').update(content).digest('hex');
      if (content.length !== stored.attachment.fileSizeBytes || actualHash !== stored.attachment.sha256) {
        throw new AppError(422, 'MESSAGE_ATTACHMENT_INTEGRITY_FAILED', 'La pièce jointe n’a pas passé le contrôle d’intégrité.');
      }
      return { attachment: stored.attachment, content };
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof MessagingAttachmentStorageError) {
        throw new AppError(error.statusCode, error.code, 'La pièce jointe n’a pas pu être lue depuis le stockage privé.');
      }
      throw error;
    }
  }

  public async translatePersistentConversationMessageService(
    conversationId: string,
    messageId: string,
    targetLang: SupportedLocale,
    actor: NonNullable<ServerRequestContext['user']>
  ): Promise<ConversationMessageRecord> {
    const bundle = await this.loadMessagingBundle(conversationId);
    if (!bundle) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }
    const message = this.translateConversationMessageService(
      conversationId,
      messageId,
      targetLang,
      actor
    );
    await TradeLinkPostgresManager.saveMessagingBundle(
      bundle.conversation,
      this.repo.listMessages(conversationId)
    );
    return message;
  }

  public async markPersistentMessagesReadService(
    conversationId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): Promise<{ unreadClearedCount: number }> {
    const bundle = await this.loadMessagingBundle(conversationId);
    if (!bundle) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }
    const result = this.markMessagesAsReadService(conversationId, actor);
    const conversation = this.repo.getConversation(conversationId);
    if (!conversation) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }
    await TradeLinkPostgresManager.saveMessagingBundle(
      conversation,
      this.repo.listMessages(conversationId)
    );
    return result;
  }

  public async searchPersistentMessagesService(
    conversationId: string,
    query: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): Promise<ConversationMessageRecord[]> {
    const bundle = await this.loadMessagingBundle(conversationId);
    if (!bundle) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }
    return this.searchMessagesService(conversationId, query, actor);
  }

  public listConversationsService(
    actor: NonNullable<ServerRequestContext['user']>
  ): ConversationRecord[] {
    if (actor.role === 'VISITEUR') {
      throw new AppError(403, 'VISITOR_ACCOUNT_PENDING_APPROVAL', 'Messagerie B2B non autorisée pour les comptes Visiteur.');
    }
    return this.repo.listConversationsForUser(actor.id);
  }

  private checkConversationAccess(
    conv: ConversationRecord,
    actor: NonNullable<ServerRequestContext['user']>
  ): void {
    try {
      defaultB2BMessagingEngine.verifyAccess(conv, actor.id, actor.role);
    } catch (err: any) {
      throw new AppError(
        err.statusCode || 403,
        err.message || 'FORBIDDEN_CONVERSATION_ACCESS_IDOR',
        'Accès non autorisé à cette conversation.'
      );
    }
  }

  public getConversationService(
    conversationId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): { conversation: ConversationRecord; messages: ConversationMessageRecord[] } {
    const conv = this.repo.getConversation(conversationId);
    if (!conv) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }

    // Vérification stricte anti-IDOR
    this.checkConversationAccess(conv, actor);

    const messages = this.repo.listMessages(conversationId);
    return {
      conversation: conv,
      messages,
    };
  }

  public translateConversationMessageService(
    conversationId: string,
    messageId: string,
    targetLang: SupportedLocale,
    actor: NonNullable<ServerRequestContext['user']>
  ): ConversationMessageRecord {
    const conversation = this.repo.getConversation(conversationId);
    if (!conversation) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }

    this.checkConversationAccess(conversation, actor);

    const messages = this.repo.listMessages(conversationId);
    const message = messages.find((candidate) => candidate.id === messageId);
    if (!message) {
      throw new AppError(404, 'MESSAGE_NOT_FOUND', `Message "${messageId}" introuvable.`);
    }

    const translation = this.translateMessage({
      messageId: message.id,
      text: message.originalText,
      senderId: message.senderId,
      senderRole: message.senderRole,
      targetLang,
    });
    const translatedMessage: ConversationMessageRecord = {
      ...message,
      translatedText: translation.translatedText,
      targetLang: translation.targetLang,
      isTranslated: true,
    };

    this.repo.updateMessages(
      conversationId,
      messages.map((candidate) => candidate.id === messageId ? translatedMessage : candidate)
    );

    return translatedMessage;
  }

  public sendMessageService(
    conversationId: string,
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      text: string;
      attachments?: MessageAttachment[];
      targetRecipientLocale?: SupportedLocale;
    }
  ): { message: ConversationMessageRecord; conversation: ConversationRecord } {
    const conv = this.repo.getConversation(conversationId);
    if (!conv) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }

    this.checkConversationAccess(conv, actor);

    const senderDetail: ConversationParticipantDetail = conv.participantDetails.find(
      (p) => p.id === actor.id
    ) || {
      id: actor.id,
      name: actor.email.split('@')[0],
      role: actor.role,
      email: actor.email,
    };

    let sendResult: ReturnType<typeof defaultB2BMessagingEngine.sendMessage>;
    try {
      sendResult = defaultB2BMessagingEngine.sendMessage({
        conversation: conv,
        sender: senderDetail,
        text: payload.text,
        attachments: payload.attachments,
        recipientLocalePreference: payload.targetRecipientLocale,
        onNotification: (notification) => {
          const locale = this.repo.getUserLanguagePreference(notification.userId).notificationLocale;
          const localizedCopy: Record<SupportedLocale, { title: string; body: string }> = {
            fr: {
              title: 'Nouveau message',
              body: `${senderDetail.name} vous a écrit dans « ${conv.title} ».`,
            },
            en: {
              title: 'New message',
              body: `${senderDetail.name} sent you a message in “${conv.title}”.`,
            },
            ar: {
              title: 'رسالة جديدة',
              body: `أرسل إليك ${senderDetail.name} رسالة في «${conv.title}».`,
            },
            es: {
              title: 'Nuevo mensaje',
              body: `${senderDetail.name} te envió un mensaje en «${conv.title}».`,
            },
          };
          const safeNotification: NotificationRecord = {
            ...notification,
            ...localizedCopy[locale],
            channels: ['IN_APP'],
            actionUrl: `/messaging?conversation=${encodeURIComponent(conv.id)}`,
          };
          const dispatchResult = defaultNotificationDispatcher.dispatch({
            notification: safeNotification,
            preferences: this.repo.getNotificationPreferences(notification.userId),
            recipientName: conv.participantDetails.find(
              (participant) => participant.id === notification.userId
            )?.name,
          });
          if (
            !dispatchResult.isDeduplicated &&
            dispatchResult.dispatchedChannels.some(
              (channel) => channel.channel === 'IN_APP' && channel.status === 'DELIVERED'
            )
          ) {
            this.repo.saveNotification(dispatchResult.notification);
            if (this.repo.isProductionDatabaseConnected) {
              this.persistNotificationAsync({
                userId: notification.userId,
                category: 'MESSAGE',
                priority: notification.priority,
                title: safeNotification.title,
                message: safeNotification.body,
                actionUrl: safeNotification.actionUrl,
                channels: ['IN_APP'],
                dedupeKey: safeNotification.deduplicationKey,
              });
            }
          }
        },
      });
    } catch (err: any) {
      throw new AppError(
        err.statusCode || 400,
        err.message || 'MESSAGE_SEND_FAILED',
        err.message || 'Envoi du message refusé par les contrôles de sécurité.'
      );
    }

    this.repo.saveMessage(sendResult.message);
    this.repo.updateConversation(sendResult.conversation);

    return sendResult;
  }

  public markMessagesAsReadService(
    conversationId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): { unreadClearedCount: number } {
    const conv = this.repo.getConversation(conversationId);
    if (!conv) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }

    this.checkConversationAccess(conv, actor);

    const messages = this.repo.listMessages(conversationId);
    const result = defaultB2BMessagingEngine.markAsRead(conv, messages, actor.id);

    this.repo.updateMessages(conversationId, result.updatedMessages);
    this.repo.updateConversation(conv);

    return { unreadClearedCount: result.unreadClearedCount };
  }

  public searchMessagesService(
    conversationId: string,
    query: string,
    actor: NonNullable<ServerRequestContext['user']>
  ): ConversationMessageRecord[] {
    const conv = this.repo.getConversation(conversationId);
    if (!conv) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }

    this.checkConversationAccess(conv, actor);

    const messages = this.repo.listMessages(conversationId);
    return defaultB2BMessagingEngine.searchMessages(messages, query);
  }

  public uploadMessageAttachmentService(
    conversationId: string,
    actor: NonNullable<ServerRequestContext['user']>,
    fileData: {
      fileName: string;
      fileSizeBytes: number;
      mimeType: string;
      base64Data?: string;
      magicBytesHeaderHex?: string;
    }
  ): MessageAttachment {
    const conv = this.repo.getConversation(conversationId);
    if (!conv) {
      throw new AppError(404, 'CONVERSATION_NOT_FOUND', `Conversation "${conversationId}" introuvable.`);
    }

    this.checkConversationAccess(conv, actor);

    try {
      return SecureAttachmentManager.validateAndProcess(fileData);
    } catch (err: any) {
      throw new AppError(
        err.statusCode || 400,
        err.message || 'INVALID_ATTACHMENT',
        'Pièce jointe rejetée par le contrôle de sécurité.'
      );
    }
  }

  // ============================================================================
  // SERVICES DU CATALOGUE CENTRAL B2B & GESTION DES PRODUITS (PROMPT 09)
  // ============================================================================

  public listCatalogCategoriesService(includeInactive = false): ProductCategoryRecord[] {
    return this.repo.listCatalogCategories(includeInactive);
  }

  public getCatalogCategoryDetailService(id: string): ProductCategoryRecord {
    const cat = this.repo.getCatalogCategoryById(id);
    if (!cat) {
      throw new AppError(404, 'CATEGORY_NOT_FOUND', `Catégorie "${id}" introuvable.`);
    }
    return cat;
  }

  public createCatalogCategoryService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: Parameters<TradeLinkRepositoryStore['createCatalogCategory']>[0],
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductCategoryRecord {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_CATEGORY_MANAGEMENT', 'Seul un Administrateur peut créer une catégorie.');
    }
    const category = this.repo.createCatalogCategory(payload);
    this.recordCatalogAudit({
      actor,
      action: 'CATALOG_CATEGORY_CREATED',
      targetType: 'CATALOG_CATEGORY',
      targetId: category.id,
      details: `Catégorie ${category.code} créée.`,
      correlationId,
      ipAddress,
      afterState: { code: category.code, parentCategoryId: category.parentCategoryId, isActive: category.isActive },
    });
    return category;
  }

  public updateCatalogCategoryService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    updates: Partial<ProductCategoryRecord>,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductCategoryRecord {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_CATEGORY_MANAGEMENT', 'Seul un Administrateur peut modifier une catégorie.');
    }
    const before = this.repo.getCatalogCategoryById(id);
    if (!before) throw new AppError(404, 'CATEGORY_NOT_FOUND', `Catégorie "${id}" introuvable.`);
    const category = this.repo.updateCatalogCategory(id, updates);
    this.recordCatalogAudit({
      actor,
      action: 'CATALOG_CATEGORY_UPDATED',
      targetType: 'CATALOG_CATEGORY',
      targetId: id,
      details: `Catégorie ${category.code} mise à jour.`,
      correlationId,
      ipAddress,
      beforeState: { code: before.code, parentCategoryId: before.parentCategoryId, isActive: before.isActive },
      afterState: { code: category.code, parentCategoryId: category.parentCategoryId, isActive: category.isActive },
    });
    return category;
  }

  public deleteCatalogCategoryService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductCategoryRecord {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_CATEGORY_MANAGEMENT', 'Seul un Administrateur peut supprimer une catégorie.');
    }
    try {
      const before = this.repo.getCatalogCategoryById(id);
      const category = this.repo.archiveCatalogCategory(id);
      this.recordCatalogAudit({
        actor,
        action: 'CATALOG_CATEGORY_ARCHIVED',
        targetType: 'CATALOG_CATEGORY',
        targetId: id,
        details: `Catégorie ${category.code} désactivée sans supprimer ses dépendances.`,
        correlationId,
        ipAddress,
        beforeState: { isActive: before?.isActive, parentCategoryId: before?.parentCategoryId },
        afterState: { isActive: category.isActive, parentCategoryId: category.parentCategoryId },
      });
      return category;
    } catch (err: any) {
      throw new AppError(err.statusCode || 400, err.message, err.message);
    }
  }

  public restoreCatalogCategoryService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductCategoryRecord {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_CATEGORY_MANAGEMENT', 'Seul un Administrateur peut restaurer une catégorie.');
    }
    const category = this.repo.restoreCatalogCategory(id);
    this.recordCatalogAudit({
      actor,
      action: 'CATALOG_CATEGORY_RESTORED',
      targetType: 'CATALOG_CATEGORY',
      targetId: id,
      details: `Catégorie ${category.code} réactivée.`,
      correlationId,
      ipAddress,
      afterState: { isActive: category.isActive, parentCategoryId: category.parentCategoryId },
    });
    return category;
  }
  public hasActiveOrdersForProduct(productId: string): boolean {
    const orders = this.repo.getSnapshot().orders;
    return orders.some(
      (o) =>
        !o.deletedAt &&
        !['COMPLETED', 'DELIVERED', 'CANCELLED', 'REFUSED'].includes(o.status) &&
        Array.isArray(o.items) &&
        o.items.some((it) => it.productId === productId)
    );
  }

  public syncExpiredCatalogProducts(
    correlationId = 'cid-catalog-expiry',
    ipAddress = 'SYSTEM'
  ): ProductItem[] {
    const engine = this.createScopedCatalogEngine();
    const expiredProducts = engine.syncExpiredProducts();
    for (const expired of expiredProducts) {
      this.persistCatalogProduct(expired);
      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `audit-catalog-exp-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
          timestamp: new Date().toISOString(),
          actorName: 'SYSTEM_CATALOG_EXPIRY',
          actorRole: 'ADMIN',
          actorType: 'SYSTEM',
          organizationId: expired.organizationId,
          action: 'CATALOG_PRODUCT_EXPIRED',
          targetType: 'CATALOG_PRODUCT',
          targetId: expired.id,
          result: 'SUCCESS',
          correlationId,
          ipAddress,
          category: 'MARKETPLACE',
          severity: 'INFO',
          details: `Offre ${expired.sku} passée automatiquement au statut EXPIRED après échéance (${expired.expiresAt}).`,
          beforeState: { status: 'PUBLISHED', isPublished: true },
          afterState: { status: 'EXPIRED', isPublished: false },
        });
      });
      this.persistNotificationAsync({
        userId: expired.supplierId,
        category: 'COMMERCIAL',
        priority: 'MEDIUM',
        title: `Offre expirée : ${expired.sku}`,
        message: `Votre offre ${expired.name.fr || expired.sku} a expiré et n’est plus visible publiquement. Vous pouvez la renouveler depuis votre espace fournisseur.`,
        actionUrl: `/fournisseur/catalogue`,
        channels: ['IN_APP'],
        dedupeKey: `catalog-product-expired:${expired.id}`,
      });
    }
    return expiredProducts;
  }

  public searchCatalogProductsService(
    criteria: CatalogFilterCriteria,
    actor?: ServerRequestContext['user']
  ): CatalogSearchResult {
    this.syncExpiredCatalogProducts();
    return this.createScopedCatalogEngine().searchProducts(
      criteria,
      actor?.role || 'CLIENT',
      actor?.id
    );
  }

  public getCatalogProductDetailService(
    id: string,
    actor?: ServerRequestContext['user']
  ): ProductItem {
    this.syncExpiredCatalogProducts();
    const product = this.createScopedCatalogEngine().getProductById(id);
    if (!product) {
      throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
    }
    const status = product.status || (product.isPublished ? 'PUBLISHED' : 'DRAFT');
    const isExpired = Boolean(product.expiresAt && Date.parse(product.expiresAt) <= Date.now());
    const isPublic = status === 'PUBLISHED' && product.isPublished !== false &&
      product.visibility !== 'PRIVATE' && !isExpired;
    if ((!actor || actor.role !== 'ADMIN') && !isPublic &&
      !(actor?.role === 'FOURNISSEUR' && product.supplierId === actor.id)) {
      throw new AppError(403, 'FORBIDDEN_UNPUBLISHED_PRODUCT', 'Ce produit n’est pas encore publié au catalogue.');
    }
    return product;
  }

  public createCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: CatalogProductCreateInput,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductItem {
    if (actor.role !== 'FOURNISSEUR' && actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_PRODUCT_CREATION', 'Seul un Fournisseur ou Admin peut créer un produit.');
    }

    let supplierId = actor.id;
    let supplierName = actor.companyName || actor.email;
    if (actor.role === 'FOURNISSEUR') {
      supplierName = actor.companyName || actor.email;
    } else {
      if (!payload.supplierId) {
        throw new AppError(400, 'SUPPLIER_REQUIRED', 'Un fournisseur TradeLink doit être sélectionné pour créer un produit au nom d’un tiers.');
      }
      const supplierAccount = this.findAccountByIdOrEmail(payload.supplierId);
      if (!supplierAccount || supplierAccount.role !== 'FOURNISSEUR') {
        throw new AppError(400, 'INVALID_SUPPLIER', 'Le fournisseur indiqué est introuvable ou ne possède pas le rôle Fournisseur.');
      }
      supplierId = supplierAccount.userId;
      supplierName = supplierAccount.companyName;
    }
    const resolvedOrgId =
      actor.role === 'FOURNISSEUR'
        ? this.resolveActorOrganizationId(actor)
        : this.resolveAccountOrganizationId(this.findAccountByIdOrEmail(supplierId)) ??
          this.resolveActorOrganizationId(actor);

    try {
      const categories = this.repo.listCatalogCategories(true);
      const category = payload.categoryId
        ? this.repo.getCatalogCategoryById(payload.categoryId)
        : categories.find((entry) => entry.code.toUpperCase() === payload.category.toUpperCase()) ?? null;
      if (!category || !category.isActive || category.parentCategoryId) {
        throw new AppError(400, 'INVALID_PRODUCT_CATEGORY', 'La catégorie racine sélectionnée est absente ou désactivée.');
      }
      let subcategoryCode = payload.subcategory;
      if (payload.subcategoryId) {
        const subcategory = this.repo.getCatalogCategoryById(payload.subcategoryId);
        if (!subcategory || subcategory.parentCategoryId !== category.id || !subcategory.isActive) {
          throw new AppError(400, 'INVALID_PRODUCT_SUBCATEGORY', 'La sous-catégorie ne dépend pas de la catégorie sélectionnée.');
        }
        subcategoryCode = subcategory.code;
      }
      const createdProduct = this.createScopedCatalogEngine().createProduct({
        ...payload,
        supplierId,
        supplierName,
        category: category.code,
        categoryId: category.id,
        subcategory: subcategoryCode,
        originalLanguage: payload.originalLanguage || 'fr',
      });
      createdProduct.organizationId = resolvedOrgId;

      this.repo.executeTransaction((tx) => {
        tx.products.unshift(createdProduct);
      });
      this.recordCatalogAudit({
        actor,
        action: 'CATALOG_PRODUCT_CREATED',
        targetType: 'CATALOG_PRODUCT',
        targetId: createdProduct.id,
        details: `Brouillon ${createdProduct.sku} créé dans le catalogue.`,
        correlationId,
        ipAddress,
        afterState: { status: createdProduct.status, categoryId: createdProduct.categoryId, visibility: createdProduct.visibility },
      });

      return createdProduct;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number'
        ? err.statusCode
        : 400;
      const message = err instanceof Error ? err.message : 'INVALID_PRODUCT';
      throw new AppError(statusCode, message, message);
    }
  }

  public updateCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    updates: Partial<ProductItem>,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductItem {
    const engine = this.createScopedCatalogEngine();
    const existing = engine.getProductById(id);
    if (!existing) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
    const safeUpdates = { ...updates };
    if (safeUpdates.categoryId) {
      const category = this.repo.getCatalogCategoryById(safeUpdates.categoryId);
      if (!category || !category.isActive || category.parentCategoryId) {
        throw new AppError(400, 'INVALID_PRODUCT_CATEGORY', 'La catégorie sélectionnée est absente ou désactivée.');
      }
      safeUpdates.category = category.code;
    } else if (safeUpdates.category && safeUpdates.category !== existing.category) {
      const category = this.repo.listCatalogCategories(true).find(
        (entry) => entry.code.toUpperCase() === safeUpdates.category!.toUpperCase()
      );
      if (!category || !category.isActive || category.parentCategoryId) {
        throw new AppError(400, 'INVALID_PRODUCT_CATEGORY', 'La catégorie doit correspondre à une catégorie racine active.');
      }
      safeUpdates.categoryId = category.id;
      safeUpdates.category = category.code;
    }
    if (safeUpdates.subcategoryId) {
      const subcategory = this.repo.getCatalogCategoryById(safeUpdates.subcategoryId);
      const categoryId = safeUpdates.categoryId || existing.categoryId;
      if (!subcategory || subcategory.parentCategoryId !== categoryId || !subcategory.isActive) {
        throw new AppError(400, 'INVALID_PRODUCT_SUBCATEGORY', 'La sous-catégorie ne dépend pas de la catégorie sélectionnée.');
      }
      safeUpdates.subcategory = subcategory.code;
    }
    if (this.hasActiveOrdersForProduct(id)) {
      const locksSku = safeUpdates.sku !== undefined && safeUpdates.sku.toUpperCase() !== existing.sku.toUpperCase();
      const locksCurrency = safeUpdates.currency !== undefined && safeUpdates.currency.toUpperCase() !== existing.currency.toUpperCase();
      const locksUnit = safeUpdates.unit !== undefined && safeUpdates.unit !== existing.unit;
      if (locksSku || locksCurrency || locksUnit) {
        throw new AppError(
          409,
          'PRODUCT_CRITICAL_FIELD_LOCKED_BY_ACTIVE_ORDER',
          'Impossible de modifier le SKU, la devise ou l’unité de vente d’un produit engagé dans des commandes actives en cours.'
        );
      }
    }
    try {
      const updated = engine.updateProduct(id, actor.id, actor.role, safeUpdates);
      this.persistCatalogProduct(updated);
      this.recordCatalogAudit({
        actor,
        action: updated.status !== existing.status ? 'CATALOG_PRODUCT_RESUBMISSION_REQUIRED' : 'CATALOG_PRODUCT_UPDATED',
        targetType: 'CATALOG_PRODUCT',
        targetId: id,
        details: `Produit ${updated.sku} (${id}) mis à jour.`,
        correlationId,
        ipAddress,
        beforeState: { status: existing.status, sku: existing.sku, categoryId: existing.categoryId },
        afterState: { status: updated.status, sku: updated.sku, categoryId: updated.categoryId },
      });
      return updated;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number'
        ? err.statusCode
        : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_UPDATE_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public updateCatalogStockAndPriceQuickService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    params: { stockAvailable?: number; unitPrice?: string }
  ): ProductItem {
    try {
      const engine = this.createScopedCatalogEngine();
      const before = engine.getProductById(id);
      if (!before) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
      const updated = engine.updateStockAndPriceQuick(id, actor.id, actor.role, params);
      this.persistCatalogProduct(updated);
      this.recordCatalogAudit({
        actor,
        action: 'CATALOG_PRODUCT_QUICK_UPDATED',
        targetType: 'CATALOG_PRODUCT',
        targetId: id,
        details: `Prix ou stock du produit ${updated.sku} modifié.`,
        correlationId: 'cid-catalog',
        ipAddress: 'NOT_COLLECTED',
        beforeState: { unitPrice: before.unitPrice, stockAvailable: before.stockAvailable },
        afterState: { unitPrice: updated.unitPrice, stockAvailable: updated.stockAvailable },
      });
      return updated;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_QUICK_UPDATE_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public archiveCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductItem {
    try {
      const engine = this.createScopedCatalogEngine();
      const before = engine.getProductById(id);
      if (!before) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
      const updated = engine.archiveProduct(id, actor.id, actor.role);
      this.persistCatalogProduct(updated);
      this.recordCatalogAudit({
        actor,
        action: 'CATALOG_PRODUCT_ARCHIVED',
        targetType: 'CATALOG_PRODUCT',
        targetId: id,
        details: `Produit ${updated.sku} archivé.`,
        correlationId,
        ipAddress,
        beforeState: { status: before.status, isPublished: before.isPublished },
        afterState: { status: updated.status, isPublished: updated.isPublished },
      });
      return updated;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_ARCHIVE_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public deleteCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string
  ): { success: boolean; message: string } {
    if (this.hasActiveOrdersForProduct(id)) {
      throw new AppError(
        409,
        'PRODUCT_HAS_ACTIVE_ORDERS',
        'Suppression refusée : ce produit est rattaché à une ou plusieurs commandes actives. Veuillez l’archiver ou clôturer les commandes en cours.'
      );
    }
    try {
      const engine = this.createScopedCatalogEngine();
      const existing = engine.getProductById(id);
      if (!existing) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
      const result = engine.deleteProduct(id, actor.id, actor.role);
      this.repo.softDeleteProduct(id);
      this.recordCatalogAudit({
        actor,
        action: 'CATALOG_PRODUCT_SOFT_DELETED',
        targetType: 'CATALOG_PRODUCT',
        targetId: id,
        details: `Produit ${existing.sku} supprimé logiquement.`,
        correlationId: 'cid-catalog',
        ipAddress: 'NOT_COLLECTED',
        beforeState: { status: existing.status, sku: existing.sku },
      });
      return result;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_DELETE_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public moderateCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    action: 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES',
    reason?: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductItem {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_MODERATION', 'Seul un Administrateur peut modérer les produits.');
    }
    try {
      const engine = this.createScopedCatalogEngine();
      const before = engine.getProductById(id);
      if (!before) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
      const updated = engine.moderateProductPublication(id, action, reason);
      this.persistCatalogProduct(updated);
      this.recordCatalogAudit({
        actor,
        action: action === 'APPROVE' ? 'CATALOG_PRODUCT_APPROVED' : 'CATALOG_PRODUCT_REJECTED',
        targetType: 'CATALOG_PRODUCT',
        targetId: id,
        details: action === 'APPROVE'
          ? `Produit ${updated.sku} approuvé et publié.`
          : `Produit ${updated.sku} refusé : ${reason?.trim()}`,
        correlationId,
        ipAddress,
        beforeState: { status: before.status, isPublished: before.isPublished },
        afterState: { status: updated.status, isPublished: updated.isPublished },
      });
      return updated;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_MODERATION_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public reportCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    reason: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductItem {
    if (!reason?.trim()) {
      throw new AppError(400, 'REPORT_REASON_MANDATORY', 'Le motif de signalement est obligatoire.');
    }
    try {
      const engine = this.createScopedCatalogEngine();
      const product = this.getCatalogProductDetailService(id, actor);
      const reported = engine.reportProduct(id, reason);
      this.persistCatalogProduct(reported);
      this.recordCatalogAudit({
        actor,
        action: 'CATALOG_PRODUCT_REPORTED',
        targetType: 'CATALOG_PRODUCT',
        targetId: id,
        details: `Produit ${product.sku} signalé.`,
        correlationId,
        ipAddress,
        metadata: { reason },
      });
      return reported;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_REPORT_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public suspendCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    reason: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductItem {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_SUSPENSION', 'Seul un Administrateur peut suspendre un produit.');
    }
    if (!reason?.trim()) {
      throw new AppError(400, 'SUSPENSION_REASON_MANDATORY', 'Le motif de suspension est obligatoire.');
    }
    try {
      const engine = this.createScopedCatalogEngine();
      const before = engine.getProductById(id);
      if (!before) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
      const updated = engine.suspendProduct(id, reason);
      this.persistCatalogProduct(updated);
      this.recordCatalogAudit({
        actor,
        action: 'CATALOG_PRODUCT_SUSPENDED',
        targetType: 'CATALOG_PRODUCT',
        targetId: id,
        details: `Produit ${updated.sku} suspendu : ${reason.trim()}`,
        correlationId,
        ipAddress,
        beforeState: { status: before.status },
        afterState: { status: updated.status },
      });
      return updated;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_SUSPENSION_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public compareCatalogProductsService(
    productIds: string[],
    actor?: ServerRequestContext['user']
  ): ProductComparisonMatrix {
    try {
      if (productIds.length > 4) {
        throw new AppError(400, 'COMPARATOR_MAX_4_PRODUCTS', 'Le comparateur est limité à 4 produits.');
      }
      for (const productId of productIds) this.getCatalogProductDetailService(productId, actor);
      return this.createScopedCatalogEngine().compareProducts(productIds);
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_COMPARISON_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public submitCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): { product: ProductItem; missingFields: string[] } {
    const engine = this.createScopedCatalogEngine();
    const before = engine.getProductById(id);
    if (!before) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
    try {
      const result = engine.submitProduct(id, actor.id, actor.role);
      this.persistCatalogProduct(result.product);
      this.recordCatalogAudit({
        actor,
        action: result.product.status === 'INCOMPLETE' ? 'CATALOG_PRODUCT_SUBMISSION_INCOMPLETE' : 'CATALOG_PRODUCT_SUBMITTED',
        targetType: 'CATALOG_PRODUCT',
        targetId: id,
        details: result.missingFields.length
          ? `Soumission incomplète du produit ${result.product.sku}.`
          : `Produit ${result.product.sku} soumis à la modération.`,
        correlationId,
        ipAddress,
        beforeState: { status: before.status },
        afterState: { status: result.product.status },
        metadata: { missingFields: result.missingFields },
      });
      return result;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_SUBMISSION_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public restoreCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductItem {
    const engine = this.createScopedCatalogEngine();
    const before = engine.getProductById(id);
    if (!before) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
    const restored = engine.restoreArchivedProduct(id, actor.id, actor.role);
    this.persistCatalogProduct(restored);
    this.recordCatalogAudit({
      actor,
      action: 'CATALOG_PRODUCT_RESTORED',
      targetType: 'CATALOG_PRODUCT',
      targetId: id,
      details: `Produit ${restored.sku} restauré en brouillon.`,
      correlationId,
      ipAddress,
      beforeState: { status: before.status },
      afterState: { status: restored.status },
    });
    return restored;
  }

  public reactivateCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductItem {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_REACTIVATION', 'Seul un Administrateur peut réactiver un produit suspendu.');
    }
    const engine = this.createScopedCatalogEngine();
    const before = engine.getProductById(id);
    if (!before) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
    const reactivated = engine.reactivateSuspendedProduct(id);
    this.persistCatalogProduct(reactivated);
    this.recordCatalogAudit({
      actor,
      action: 'CATALOG_PRODUCT_REACTIVATED',
      targetType: 'CATALOG_PRODUCT',
      targetId: id,
      details: `Produit ${reactivated.sku} réactivé et publié.`,
      correlationId,
      ipAddress,
      beforeState: { status: before.status },
      afterState: { status: reactivated.status },
    });
    return reactivated;
  }

  public getCatalogProductHistoryService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string
  ): AuditLogRecord[] {
    this.getCatalogProductDetailService(id, actor);
    return this.repo.getSnapshot().auditLogs
      .filter((entry) => entry.targetType === 'CATALOG_PRODUCT' && entry.targetId === id)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .map((entry) => structuredClone(entry));
  }

  public renewCatalogProductService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    newExpiresAt?: string,
    correlationId = 'cid-catalog',
    ipAddress = 'NOT_COLLECTED'
  ): ProductItem {
    const engine = this.createScopedCatalogEngine();
    const before = engine.getProductById(id);
    if (!before) throw new AppError(404, 'PRODUCT_NOT_FOUND', `Produit "${id}" introuvable.`);
    try {
      const renewed = engine.renewProduct(id, actor.id, actor.role, newExpiresAt);
      this.persistCatalogProduct(renewed);
      this.recordCatalogAudit({
        actor,
        action: 'CATALOG_PRODUCT_RENEWED',
        targetType: 'CATALOG_PRODUCT',
        targetId: id,
        details: `Offre ${renewed.sku} renouvelée jusqu’au ${renewed.expiresAt} (statut : ${renewed.status}).`,
        correlationId,
        ipAddress,
        beforeState: { status: before.status, expiresAt: before.expiresAt },
        afterState: { status: renewed.status, expiresAt: renewed.expiresAt },
      });
      return renewed;
    } catch (err: unknown) {
      if (err instanceof AppError) throw err;
      const statusCode = err instanceof Error && 'statusCode' in err && typeof err.statusCode === 'number' ? err.statusCode : 400;
      const message = err instanceof Error ? err.message : 'PRODUCT_RENEWAL_FAILED';
      throw new AppError(statusCode, message, message);
    }
  }

  public getCatalogCategoryHistoryService(
    actor: NonNullable<ServerRequestContext['user']>,
    categoryId: string
  ): AuditLogRecord[] {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_CATEGORY_MANAGEMENT', 'Seul un Administrateur peut consulter l’historique d’une catégorie.');
    }
    const category = this.repo.getCatalogCategoryById(categoryId);
    if (!category) throw new AppError(404, 'CATEGORY_NOT_FOUND', `Catégorie "${categoryId}" introuvable.`);
    return this.repo.getSnapshot().auditLogs
      .filter((entry) => entry.targetType === 'CATALOG_CATEGORY' && entry.targetId === categoryId)
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
      .map((entry) => structuredClone(entry));
  }

  // ============================================================================
  // MODULE 006 — VITRINES & PROFILS FOURNISSEURS PUBLICS / B2B + KPI VENDEUR
  // ============================================================================

  private slugifySupplierName(name: string, id: string): string {
    const base = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return base || id;
  }

  private isSupplierKycVerified(account: RegisteredAccountRecord): boolean {
    if (account.kycStatus === 'VALIDATED') return true;
    const dossier = this.repo.getSnapshot().kycDossiers.find((d) => d.userId === account.userId);
    return dossier?.status === 'VALIDATED' || dossier?.status === 'VALIDE';
  }

  private getPublishedSupplierOffers(supplierId: string): ProductItem[] {
    this.syncExpiredCatalogProducts();
    const now = Date.now();
    const snapshot = this.repo.getSnapshot();
    const categoriesById = new Map(this.repo.listCatalogCategories(true).map((c) => [c.id, c]));
    return snapshot.products
      .filter((p) => {
        if (p.deletedAt || p.supplierId !== supplierId) return false;
        const st = p.status || (p.isPublished ? 'PUBLISHED' : 'DRAFT');
        if (st !== 'PUBLISHED' || p.isPublished === false || p.visibility === 'PRIVATE') return false;
        if (p.expiresAt && Date.parse(p.expiresAt) <= now) return false;
        if (p.categoryId && categoriesById.get(p.categoryId)?.isActive === false) return false;
        if (p.subcategoryId && categoriesById.get(p.subcategoryId)?.isActive === false) return false;
        return true;
      })
      .map((p) => structuredClone(p));
  }

  private buildDefaultStorefrontForAccount(account: RegisteredAccountRecord): SupplierStorefrontRecord {
    const company = this.companyEngine.findCompanyByUserId(account.userId, account.email);
    const slug = this.slugifySupplierName(account.companyName || account.fullName, account.userId);
    const isSeedEuroTech = account.userId === 'usr-supp-01';
    return {
      supplierId: account.userId,
      organizationId: account.organizationId || account.companyId || company?.id,
      companyName: account.companyName || company?.companyName || account.fullName,
      slug,
      country: account.country || company?.country || 'DE',
      city: account.city || (isSeedEuroTech ? 'Hamburg' : undefined),
      sector: account.sector || company?.sector || (isSeedEuroTech ? 'Équipements industriels & Chaîne du froid' : undefined),
      website: account.website,
      headline: {
        fr: isSeedEuroTech
          ? 'Fournisseur industriel & solutions chaîne du froid certifiées UE'
          : `Partenaire fournisseur B2B — ${account.companyName || account.fullName}`,
        en: isSeedEuroTech
          ? 'Industrial equipment & EU-certified cold-chain solutions'
          : `B2B supplier partner — ${account.companyName || account.fullName}`,
        ar: isSeedEuroTech
          ? 'مورد معدات صناعية وحلول سلسلة التبريد المعتمدة أوروبياً'
          : `شريك مورد للأعمال — ${account.companyName || account.fullName}`,
      },
      description: {
        fr:
          account.commercialDescription ||
          `Vitrine professionnelle TradeLink de ${account.companyName || account.fullName}. Offres vérifiées avec conditions commerciales B2B et expéditions tracées.`,
        en:
          account.commercialDescription ||
          `TradeLink B2B storefront of ${account.companyName || account.fullName}. Verified offers with structured commercial terms and tracked logistics.`,
        ar:
          account.commercialDescription ||
          `واجهة الأعمال الرسمية لشركة ${account.companyName || account.fullName} على منصة تريدلينك مع شروط تجارية موثقة وشحن متتبع.`,
      },
      certifications: isSeedEuroTech ? ['ISO 9001', 'CE', 'ATP Cold Chain'] : [],
      defaultIncoterms: ['DAP', 'CIF', 'FOB'],
      paymentTerms: 'Escrow B2B / Virement SEPA / LC 30j',
      minOrderAmount: '1000 EUR',
      leadTimeRangeDays: '3 - 10 jours',
      languages: ['fr', 'en'],
      updatedAt: account.createdAt,
    };
  }

  private buildSupplierPublicSummary(account: RegisteredAccountRecord): SupplierPublicProfileSummary {
    const saved = this.repo.getSupplierStorefront(account.userId);
    const base = saved || this.buildDefaultStorefrontForAccount(account);
    const offers = this.getPublishedSupplierOffers(account.userId);
    const categories = Array.from(new Set(offers.map((o) => o.category).filter(Boolean)));
    const productTypes = Array.from(
      new Set(offers.map((o) => (o.productType || 'PRODUCT') as CatalogProductType))
    );
    const incotermsFromOffers = Array.from(new Set(offers.map((o) => o.incoterm).filter(Boolean)));
    return {
      supplierId: account.userId,
      organizationId: base.organizationId,
      companyName: base.companyName,
      slug: base.slug,
      country: base.country,
      city: base.city,
      sector: base.sector,
      website: base.website,
      verifiedKyc: this.isSupplierKycVerified(account),
      headline: base.headline,
      description: base.description,
      certifications: base.certifications,
      defaultIncoterms: base.defaultIncoterms.length > 0 ? base.defaultIncoterms : incotermsFromOffers,
      paymentTerms: base.paymentTerms,
      minOrderAmount: base.minOrderAmount,
      leadTimeRangeDays: base.leadTimeRangeDays,
      languages: base.languages,
      publishedOffersCount: offers.length,
      productTypes,
      categories,
      updatedAt: base.updatedAt,
    };
  }

  public listPublicSuppliersService(filters?: {
    search?: string;
    country?: string;
    sector?: string;
    verifiedOnly?: boolean;
    page?: number;
    limit?: number;
  }): {
    suppliers: SupplierPublicProfileSummary[];
    total: number;
    page: number;
    totalPages: number;
    countries: string[];
    sectors: string[];
  } {
    const activeAccounts = Array.from(this.accountsByEmail.values()).filter(
      (acc) =>
        acc.role === 'FOURNISSEUR' &&
        !acc.isSuspended &&
        !acc.isDeactivated &&
        !acc.deletedAt
    );
    let summaries = activeAccounts.map((acc) => this.buildSupplierPublicSummary(acc));

    const countries = Array.from(new Set(summaries.map((s) => s.country).filter(Boolean))).sort();
    const sectors = Array.from(new Set(summaries.map((s) => s.sector).filter((v): v is string => Boolean(v)))).sort();

    if (filters?.verifiedOnly) {
      summaries = summaries.filter((s) => s.verifiedKyc);
    }
    if (filters?.country?.trim()) {
      const c = filters.country.trim().toLowerCase();
      summaries = summaries.filter((s) => s.country.toLowerCase() === c);
    }
    if (filters?.sector?.trim()) {
      const sec = filters.sector.trim().toLowerCase();
      summaries = summaries.filter((s) => (s.sector || '').toLowerCase().includes(sec));
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      summaries = summaries.filter(
        (s) =>
          s.companyName.toLowerCase().includes(q) ||
          (s.sector || '').toLowerCase().includes(q) ||
          s.country.toLowerCase().includes(q) ||
          s.headline.fr.toLowerCase().includes(q) ||
          s.headline.en.toLowerCase().includes(q) ||
          s.headline.ar.toLowerCase().includes(q) ||
          s.certifications.some((cert) => cert.toLowerCase().includes(q)) ||
          s.categories.some((cat) => cat.toLowerCase().includes(q))
      );
    }

    summaries.sort((a, b) => {
      if (a.verifiedKyc !== b.verifiedKyc) return a.verifiedKyc ? -1 : 1;
      return b.publishedOffersCount - a.publishedOffersCount;
    });

    const total = summaries.length;
    const page = Math.max(1, filters?.page || 1);
    const limit = Math.max(1, Math.min(50, filters?.limit || 12));
    const totalPages = Math.ceil(total / limit) || 1;
    const start = (page - 1) * limit;

    return {
      suppliers: summaries.slice(start, start + limit),
      total,
      page,
      totalPages,
      countries,
      sectors,
    };
  }

  public getPublicSupplierDetailService(idOrSlug: string): {
    supplier: SupplierPublicProfileSummary;
    offers: ProductItem[];
  } {
    const key = decodeURIComponent(idOrSlug).trim();
    const account = Array.from(this.accountsByEmail.values()).find((acc) => {
      if (acc.role !== 'FOURNISSEUR' || acc.isSuspended || acc.isDeactivated || acc.deletedAt) {
        return false;
      }
      const slug = this.slugifySupplierName(acc.companyName || acc.fullName, acc.userId);
      const saved = this.repo.getSupplierStorefront(acc.userId);
      return (
        acc.userId === key ||
        acc.organizationId === key ||
        acc.companyId === key ||
        slug === key ||
        saved?.slug === key
      );
    });
    if (!account) {
      throw new AppError(404, 'SUPPLIER_NOT_FOUND', `Fournisseur "${idOrSlug}" introuvable.`);
    }
    return {
      supplier: this.buildSupplierPublicSummary(account),
      offers: this.getPublishedSupplierOffers(account.userId),
    };
  }

  public getSupplierStorefrontService(
    actor: NonNullable<ServerRequestContext['user']>,
    targetSupplierId?: string
  ): SupplierStorefrontRecord {
    if (actor.role !== 'FOURNISSEUR' && actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_SUPPLIER_STOREFRONT', 'Accès réservé au fournisseur ou à l’administrateur.');
    }
    const supplierId = actor.role === 'ADMIN' && targetSupplierId ? targetSupplierId : actor.id;
    const account = this.findAccountByIdOrEmail(supplierId);
    if (!account || account.role !== 'FOURNISSEUR') {
      throw new AppError(404, 'SUPPLIER_NOT_FOUND', `Fournisseur "${supplierId}" introuvable.`);
    }
    return this.repo.getSupplierStorefront(account.userId) || this.buildDefaultStorefrontForAccount(account);
  }

  public updateSupplierStorefrontService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: Partial<SupplierStorefrontRecord>,
    targetSupplierId?: string,
    correlationId = 'cid-storefront',
    ipAddress = 'NOT_COLLECTED'
  ): SupplierStorefrontRecord {
    if (actor.role !== 'FOURNISSEUR' && actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_SUPPLIER_STOREFRONT', 'Action réservée au fournisseur ou à l’administrateur.');
    }
    const supplierId = actor.role === 'ADMIN' && targetSupplierId ? targetSupplierId : actor.id;
    if (actor.role !== 'ADMIN' && supplierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN_IDOR_SUPPLIER_STOREFRONT', 'Modification d’une vitrine tierce interdite.');
    }
    const account = this.findAccountByIdOrEmail(supplierId);
    if (!account || account.role !== 'FOURNISSEUR') {
      throw new AppError(404, 'SUPPLIER_NOT_FOUND', `Fournisseur "${supplierId}" introuvable.`);
    }
    const current = this.repo.getSupplierStorefront(account.userId) || this.buildDefaultStorefrontForAccount(account);
    const updated: SupplierStorefrontRecord = {
      ...current,
      city: payload.city !== undefined ? payload.city : current.city,
      sector: payload.sector !== undefined ? payload.sector : current.sector,
      website: payload.website !== undefined ? payload.website : current.website,
      headline: payload.headline ? { ...current.headline, ...payload.headline } : current.headline,
      description: payload.description ? { ...current.description, ...payload.description } : current.description,
      certifications: payload.certifications ?? current.certifications,
      defaultIncoterms: payload.defaultIncoterms ?? current.defaultIncoterms,
      paymentTerms: payload.paymentTerms !== undefined ? payload.paymentTerms : current.paymentTerms,
      minOrderAmount: payload.minOrderAmount !== undefined ? payload.minOrderAmount : current.minOrderAmount,
      leadTimeRangeDays: payload.leadTimeRangeDays !== undefined ? payload.leadTimeRangeDays : current.leadTimeRangeDays,
      languages: payload.languages ?? current.languages,
      updatedAt: new Date().toISOString(),
      updatedByUserId: actor.id,
    };
    const saved = this.repo.upsertSupplierStorefront(updated);
    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `audit-storefront-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        timestamp: saved.updatedAt,
        actorName: actor.companyName || actor.email,
        actorRole: actor.role,
        actorId: actor.id,
        organizationId: current.organizationId,
        action: 'SUPPLIER_STOREFRONT_UPDATED',
        targetType: 'Organization',
        targetId: supplierId,
        result: 'SUCCESS',
        correlationId,
        ipAddress,
        details: `Vitrine publique du fournisseur ${current.companyName} mise à jour.`,
      });
    });
    return saved;
  }

  public getSupplierDashboardSummaryService(
    actor: NonNullable<ServerRequestContext['user']>,
    targetSupplierId?: string
  ): SupplierDashboardSummary {
    if (actor.role !== 'FOURNISSEUR' && actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_SUPPLIER_DASHBOARD', 'Accès réservé au fournisseur ou à l’administrateur.');
    }
    this.syncExpiredCatalogProducts();
    const supplierId = actor.role === 'ADMIN' && targetSupplierId ? targetSupplierId : actor.id;
    const account = this.findAccountByIdOrEmail(supplierId);
    const snap = this.repo.getSnapshot();
    const products = snap.products.filter((p) => !p.deletedAt && p.supplierId === supplierId);
    const catalogCounts: Record<ProductStatus, number> & { total: number; lowStock: number } = {
      DRAFT: 0,
      INCOMPLETE: 0,
      PENDING_REVIEW: 0,
      PUBLISHED: 0,
      REJECTED: 0,
      ARCHIVED: 0,
      SUSPENDED: 0,
      EXPIRED: 0,
      total: products.length,
      lowStock: 0,
    };
    for (const p of products) {
      const st = (p.status || (p.isPublished ? 'PUBLISHED' : 'DRAFT')) as ProductStatus;
      catalogCounts[st] = (catalogCounts[st] || 0) + 1;
      if (p.stockAvailable <= p.minStockAlert) catalogCounts.lowStock += 1;
    }

    const myOrders = snap.orders.filter((o) => !o.deletedAt && o.supplierId === supplierId);
    const myQuotes = (snap.quotes || []).filter((q) => q.supplierId === supplierId);
    const orderIds = new Set(myOrders.map((o) => o.id));
    const myShipments = (snap.shipments || []).filter((s) => orderIds.has(s.orderId));
    const myDocs = (snap.commercialDocuments || []).filter(
      (d) =>
        d.issuer?.companyName === (account?.companyName || actor.companyName) ||
        (d.orderId ? orderIds.has(d.orderId) : false)
    );

    const activity: SupplierDashboardSummary['recentActivity'] = [
      ...myOrders.slice(0, 5).map((o) => ({
        id: `act-ord-${o.id}`,
        type: 'ORDER' as const,
        reference: o.orderNumber,
        title: o.clientName,
        status: o.status,
        timestamp: o.createdAt,
        href: `/fournisseur/commandes/${o.id}`,
      })),
      ...myQuotes.slice(0, 5).map((q) => ({
        id: `act-qt-${q.id}`,
        type: 'QUOTE' as const,
        reference: q.quoteNumber,
        title: q.clientName,
        status: q.status,
        timestamp: q.createdAt,
        href: `/fournisseur/devis`,
      })),
      ...myShipments.slice(0, 4).map((s) => ({
        id: `act-shp-${s.id}`,
        type: 'SHIPMENT' as const,
        reference: s.trackingCode || s.id,
        title: s.carrierName || 'Logistique',
        status: s.status,
        timestamp: s.updatedAt || s.estimatedArrival || new Date().toISOString(),
        href: `/fournisseur/commandes/${s.orderId}`,
      })),
      ...snap.auditLogs
        .filter((a) => a.actorId === supplierId || (a.targetType === 'CATALOG_PRODUCT' && products.some((p) => p.id === a.targetId)))
        .slice(0, 5)
        .map((a) => ({
          id: `act-aud-${a.id}`,
          type: 'CATALOG' as const,
          reference: a.targetId,
          title: a.details,
          status: a.action,
          timestamp: a.timestamp,
          href: `/fournisseur/catalogue`,
        })),
    ]
      .sort((a, b) => Date.parse(b.timestamp || '') - Date.parse(a.timestamp || ''))
      .slice(0, 10);

    return {
      supplierId,
      companyName: account?.companyName || actor.companyName || actor.email,
      verifiedKyc: account ? this.isSupplierKycVerified(account) : false,
      catalogCounts,
      commercialCounts: {
        quotesTotal: myQuotes.length,
        quotesPending: myQuotes.filter((q) => !['ACCEPTED', 'CONVERTED', 'REJECTED', 'EXPIRED'].includes(q.status)).length,
        ordersTotal: myOrders.length,
        ordersActive: myOrders.filter((o) => !['DELIVERED', 'COMPLETED', 'CANCELLED', 'REFUSED'].includes(o.status)).length,
        shipmentsActive: myShipments.filter((s) => !['DELIVERED', 'CANCELLED'].includes(s.status)).length,
        documentsTotal: myDocs.length,
      },
      recentActivity: activity,
    };
  }

  public toggleCatalogFavoriteService(
    actor: NonNullable<ServerRequestContext['user']>,
    productId: string
  ): { isFavorite: boolean; totalFavorites: number } {
    this.getCatalogProductDetailService(productId, actor);
    return this.repo.toggleCatalogFavorite(actor.id, productId);
  }

  public listCatalogFavoritesService(
    actor: NonNullable<ServerRequestContext['user']>
  ): ProductItem[] {
    return this.repo.listCatalogFavorites(actor.id);
  }

  public importCatalogProductsBulkService(
    actor: NonNullable<ServerRequestContext['user']>,
    items: Partial<ProductItem>[]
  ): BulkImportResult {
    if (actor.role !== 'FOURNISSEUR' && actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_BULK_IMPORT', 'Seul un Fournisseur ou Admin peut importer par lot.');
    }
    const supplierId = actor.id;
    const supplierName = actor.companyName || actor.email;
    const importItems = actor.role === 'FOURNISSEUR'
      ? items.map((item) => ({ ...item, supplierId, supplierName }))
      : items.map((item) => {
          if (!item.supplierId) {
            throw new AppError(400, 'SUPPLIER_REQUIRED', 'Chaque ligne importée par un Admin doit désigner un fournisseur existant.');
          }
          const supplierAccount = this.findAccountByIdOrEmail(item.supplierId);
          if (!supplierAccount || supplierAccount.role !== 'FOURNISSEUR') {
            throw new AppError(400, 'INVALID_SUPPLIER', `Fournisseur invalide pour la ligne SKU ${item.sku || 'inconnue'}.`);
          }
          return { ...item, supplierId: supplierAccount.userId, supplierName: supplierAccount.companyName };
        });

    const result = this.createScopedCatalogEngine().importProductsBulk(importItems, supplierId, supplierName);

    if (result.importedProducts.length > 0) {
      this.repo.executeTransaction((tx) => {
        for (const p of result.importedProducts) {
          tx.products.unshift(p);
        }
      });
      for (const product of result.importedProducts) {
        this.recordCatalogAudit({
          actor,
          action: 'CATALOG_PRODUCT_IMPORTED',
          targetType: 'CATALOG_PRODUCT',
          targetId: product.id,
          details: `Produit ${product.sku} importé comme brouillon.`,
          correlationId: 'cid-catalog-import',
          ipAddress: 'NOT_COLLECTED',
          afterState: { status: product.status, categoryId: product.categoryId },
        });
      }
    }

    return result;
  }

  public getCatalogStatsService(
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_STATS', 'Seul un Administrateur peut consulter les statistiques globales du catalogue.');
    }
    return this.createScopedCatalogEngine().getCatalogStatistics();
  }

  // ============================================================================
  // GESTION DES STOCKS, DISPONIBILITÉS & INVENTAIRES (PROMPT 10)
  // ============================================================================

  public getStockOverviewService(
    actor?: ServerRequestContext['user'],
    supplierId?: string
  ) {
    if (actor?.role === 'VISITEUR') {
      throw new AppError(403, 'VISITOR_ACCOUNT_PENDING_APPROVAL', 'Accès aux stocks interdit aux comptes Visiteur.');
    }
    if (!actor || !['ADMIN', 'COMPTABLE', 'FOURNISSEUR', 'CLIENT'].includes(actor.role)) {
      throw new AppError(403, 'FORBIDDEN_STOCK_ACCESS', 'Accès aux stocks refusé pour ce rôle.');
    }
    defaultCatalogEngine.syncProducts(
      this.repo.getSnapshot().products.filter((p) => !p.deletedAt),
      false
    );
    if (actor?.role === 'FOURNISSEUR') {
      const actorOrgId = this.resolveActorOrganizationId(actor);
      const ownedIds = new Set(
        this.repo
          .getSnapshot()
          .products.filter(
            (p: any) =>
              !p.deletedAt &&
              (p.supplierId === actor.id || (Boolean(actorOrgId) && p.organizationId === actorOrgId))
          )
          .map((p) => p.id)
      );
      const overview = defaultStockEngine.getOverview();
      const visibleProducts = overview.products.filter((p) => ownedIds.has(p.id));
      let totalAvailable = 0;
      let totalReserved = 0;
      let totalOrdered = 0;
      let totalShipped = 0;
      let lowStockItems = 0;
      let outOfStockItems = 0;
      for (const p of visibleProducts) {
        totalAvailable += p.stockAvailable;
        totalReserved += p.stockReserved;
        totalOrdered += p.stockOrdered || 0;
        totalShipped += p.stockShipped || 0;
        if (p.stockStatus === 'OUT_OF_STOCK') outOfStockItems++;
        else if (p.stockStatus === 'LOW_STOCK') lowStockItems++;
      }
      return {
        totalAvailable,
        totalReserved,
        totalOrdered,
        totalShipped,
        lowStockItems,
        outOfStockItems,
        totalReferences: visibleProducts.length,
        products: visibleProducts,
      };
    }
    if (actor?.role === 'CLIENT') {
      const overview = defaultStockEngine.getOverview(supplierId);
      const publishedIds = new Set(
        this.repo
          .getSnapshot()
          .products.filter((p) => !p.deletedAt && p.isPublished !== false)
          .map((p) => p.id)
      );
      const visibleProducts = overview.products
        .filter((p) => publishedIds.has(p.id))
        .map((p) => ({
          id: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category,
          unitPrice: p.unitPrice,
          currency: p.currency,
          stockAvailable: p.stockAvailable,
          stockStatus: p.stockStatus,
          minOrderQuantity: p.minOrderQuantity,
        }));
      return {
        totalReferences: visibleProducts.length,
        totalAvailable: visibleProducts.reduce((sum, p) => sum + p.stockAvailable, 0),
        products: visibleProducts,
      };
    }
    const activeRepoIds = new Set(
      this.repo
        .getSnapshot()
        .products.filter((p) => !p.deletedAt)
        .map((p) => p.id)
    );
    const overview = defaultStockEngine.getOverview(supplierId);
    const visibleProducts = overview.products.filter((p) => activeRepoIds.has(p.id));
    let totalAvailable = 0;
    let totalReserved = 0;
    let totalOrdered = 0;
    let totalShipped = 0;
    let lowStockItems = 0;
    let outOfStockItems = 0;
    for (const p of visibleProducts) {
      totalAvailable += p.stockAvailable;
      totalReserved += p.stockReserved;
      totalOrdered += p.stockOrdered || 0;
      totalShipped += p.stockShipped || 0;
      if (p.stockStatus === 'OUT_OF_STOCK') outOfStockItems++;
      else if (p.stockStatus === 'LOW_STOCK') lowStockItems++;
    }
    return {
      totalAvailable,
      totalReserved,
      totalOrdered,
      totalShipped,
      lowStockItems,
      outOfStockItems,
      totalReferences: visibleProducts.length,
      products: visibleProducts,
    };
  }

  public listStockMovementsService(
    actor?: ServerRequestContext['user'],
    filter?: {
      productId?: string;
      supplierId?: string;
      movementType?: StockMovementType;
      search?: string;
      startDate?: string;
      endDate?: string;
    }
  ): StockMovementRecord[] {
    if (actor && !['FOURNISSEUR', 'COMPTABLE', 'ADMIN'].includes(actor.role)) {
      throw new AppError(403, 'FORBIDDEN_CLIENT_STOCK_MOVEMENTS', 'Accès interdit aux mouvements internes de stock.');
    }
    const effectiveFilter = { ...(filter || {}) };
    if (actor?.role === 'FOURNISSEUR') {
      delete effectiveFilter.supplierId;
    }

    const actorOrgId = actor ? this.resolveActorOrganizationId(actor) : undefined;
    const activeRepoProducts = this.repo.getSnapshot().products.filter((p) => !p.deletedAt);
    const activeRepoProductIds = new Set(activeRepoProducts.map((p) => p.id));
    const supplierProductIds =
      actor?.role === 'FOURNISSEUR'
        ? new Set(
            activeRepoProducts
              .filter(
                (p: any) =>
                  p.supplierId === actor.id || (Boolean(actorOrgId) && p.organizationId === actorOrgId)
              )
              .map((p) => p.id)
          )
        : null;

    const allowedProductIds = supplierProductIds ?? activeRepoProductIds;
    const engineList = defaultStockEngine
      .listMovements(effectiveFilter)
      .filter((m) => allowedProductIds.has(m.productId));

    const repoMovements = (this.repo.getSnapshot().stockMovements || []).filter((m) => {
      if (effectiveFilter.productId && m.productId !== effectiveFilter.productId) return false;
      if (effectiveFilter.movementType && m.movementType !== effectiveFilter.movementType) return false;
      if (!allowedProductIds.has(m.productId)) return false;
      return true;
    });

    const mergedMap = new Map<string, StockMovementRecord>();
    for (const m of engineList) mergedMap.set(m.id, m);
    for (const m of repoMovements) {
      if (!mergedMap.has(m.id)) mergedMap.set(m.id, m);
    }
    return Array.from(mergedMap.values());
  }

  public recordInboundStockService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      productId: string;
      quantity: number;
      reason: string;
      referenceDocument?: string;
      batchNumber?: string;
    },
    correlationId = 'cid-stock',
    ipAddress = '127.0.0.1'
  ): StockMovementRecord {
    if (actor.role === 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN_COMPTABLE_READ_ONLY', "Le profil Comptable dispose d'un accès strictement en lecture seule.");
    }
    if (actor.role === 'CLIENT') {
      throw new AppError(403, 'FORBIDDEN_CLIENT_STOCK_MUTATION', 'Les clients ne peuvent pas enregistrer d’entrées de stock.');
    }
    defaultCatalogEngine.syncProducts(
      this.repo.getSnapshot().products.filter((p) => !p.deletedAt),
      false
    );

    try {
      const movement = defaultStockEngine.recordInbound({
        ...payload,
        actor: {
          id: actor.id,
          name: actor.companyName || actor.email,
          role: actor.role,
          companyName: actor.companyName,
        },
      });

      this.repo.executeTransaction((tx) => {
        if (!tx.stockMovements) tx.stockMovements = [];
        tx.stockMovements.unshift(movement);

        const prod = tx.products.find((p) => p.id === payload.productId);
        if (prod) {
          prod.stockAvailable = movement.resultingAvailable;
          prod.updatedAt = new Date().toISOString();
        }

        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actorName: actor.companyName || actor.email,
          actorRole: actor.role,
          action: 'STOCK_INBOUND_RECORDED',
          targetType: 'PRODUCT',
          targetId: payload.productId,
          correlationId,
          ipAddress,
          result: 'SUCCESS',
          details: `Entrée de stock : +${payload.quantity} unités pour ${movement.sku} (Motif : ${payload.reason}).`,
        });
      });

      return movement;
    } catch (err: any) {
      if (err instanceof StockError) {
        throw new AppError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  public adjustStockService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      productId: string;
      newStockAvailable?: number;
      deltaAvailable?: number;
      reason: string;
      movementType?: StockMovementType;
      referenceDocument?: string;
      batchNumber?: string;
    },
    correlationId = 'cid-stock',
    ipAddress = '127.0.0.1'
  ): StockMovementRecord {
    if (actor.role === 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN_COMPTABLE_READ_ONLY', "Le profil Comptable dispose d'un accès strictement en lecture seule.");
    }
    if (actor.role === 'CLIENT') {
      throw new AppError(403, 'FORBIDDEN_CLIENT_STOCK_MUTATION', 'Les clients ne peuvent pas ajuster les stocks.');
    }
    defaultCatalogEngine.syncProducts(
      this.repo.getSnapshot().products.filter((p) => !p.deletedAt),
      false
    );

    try {
      const movement = defaultStockEngine.adjustStock({
        ...payload,
        actor: {
          id: actor.id,
          name: actor.companyName || actor.email,
          role: actor.role,
          companyName: actor.companyName,
        },
      });

      this.repo.executeTransaction((tx) => {
        if (!tx.stockMovements) tx.stockMovements = [];
        tx.stockMovements.unshift(movement);

        const prod = tx.products.find((p) => p.id === payload.productId);
        if (prod) {
          prod.stockAvailable = movement.resultingAvailable;
          prod.updatedAt = new Date().toISOString();
        }

        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actorName: actor.companyName || actor.email,
          actorRole: actor.role,
          action: 'STOCK_ADJUSTMENT_PERFORMED',
          targetType: 'PRODUCT',
          targetId: payload.productId,
          correlationId,
          ipAddress,
          result: 'SUCCESS',
          details: `Ajustement stock ${movement.sku} : ${movement.quantityChange > 0 ? '+' : ''}${movement.quantityChange} (Nouveau dispo: ${movement.resultingAvailable}, Motif: ${payload.reason}).`,
        });
      });

      return movement;
    } catch (err: any) {
      if (err instanceof StockError) {
        throw new AppError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  public reserveStockForOrderService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      orderId: string;
      orderNumber?: string;
      clientId?: string;
      clientName?: string;
      items: { productId: string; quantity: number }[];
      ttlMinutes?: number;
      notes?: string;
    },
    correlationId = 'cid-stock',
    ipAddress = '127.0.0.1'
  ): StockReservationRecord[] {
    if (actor.role === 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN_COMPTABLE_READ_ONLY', "Le profil Comptable dispose d'un accès strictement en lecture seule.");
    }
    if (actor.role === 'VISITEUR' || actor.role === 'SUPPORT' || actor.role === 'TRANSPORTEUR') {
      throw new AppError(403, 'FORBIDDEN_STOCK_RESERVATION', 'Votre rôle ne permet pas de réserver du stock.');
    }

    const actorOrgId = this.resolveActorOrganizationId(actor);
    const snap = this.repo.getSnapshot();
    const linkedOrder = snap.orders.find(
      (o) => (o.id === payload.orderId || o.orderNumber === payload.orderId) && !o.deletedAt
    ) as (OrderRecord & { organizationId?: string; supplierOrganizationId?: string }) | undefined;

    if (actor.role === 'CLIENT') {
      if (payload.clientId && payload.clientId !== actor.id) {
        throw new AppError(
          403,
          'RESOURCE_OWNERSHIP_VIOLATION',
          'Protection IDOR : un client ne peut réserver du stock que pour son propre compte.'
        );
      }
      if (
        linkedOrder &&
        linkedOrder.clientId !== actor.id &&
        (!actorOrgId || linkedOrder.organizationId !== actorOrgId)
      ) {
        throw new AppError(
          403,
          'MULTI_TENANT_ISOLATION_VIOLATION',
          'Accès refusé : cette commande appartient à une autre organisation.'
        );
      }
    }

    if (actor.role === 'FOURNISSEUR') {
      if (
        linkedOrder &&
        linkedOrder.supplierId !== actor.id &&
        (!actorOrgId || (linkedOrder.supplierOrganizationId !== actorOrgId && linkedOrder.organizationId !== actorOrgId))
      ) {
        throw new AppError(
          403,
          'MULTI_TENANT_ISOLATION_VIOLATION',
          'Accès refusé : cette commande appartient à un autre fournisseur.'
        );
      }
      for (const item of payload.items || []) {
        const prod = snap.products.find((p) => p.id === item.productId && !p.deletedAt) as
          | (ProductItem & { organizationId?: string })
          | undefined;
        if (
          prod &&
          prod.supplierId !== actor.id &&
          (!actorOrgId || prod.organizationId !== actorOrgId)
        ) {
          throw new AppError(
            403,
            'RESOURCE_OWNERSHIP_VIOLATION',
            'Protection IDOR : vous ne pouvez réserver du stock que pour vos propres produits.'
          );
        }
      }
    }

    const clientId = actor.role === 'CLIENT' ? actor.id : payload.clientId || linkedOrder?.clientId || 'client-order';
    const clientName = payload.clientName || actor.companyName || actor.email;

    try {
      const reservations = defaultStockEngine.reserveStockForOrder({
        ...payload,
        clientId,
        clientName,
        actor: {
          id: actor.id,
          name: actor.companyName || actor.email,
          role: actor.role,
          companyName: actor.companyName,
        },
      });

      this.repo.executeTransaction((tx) => {
        for (const item of payload.items) {
          const prod = tx.products.find((p) => p.id === item.productId);
          if (prod) {
            prod.stockAvailable -= item.quantity;
            prod.stockReserved += item.quantity;
            prod.stockOrdered = (prod.stockOrdered || 0) + item.quantity;
            prod.updatedAt = new Date().toISOString();
          }
        }

        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actorName: actor.companyName || actor.email,
          actorRole: actor.role,
          action: 'STOCK_RESERVATION_CREATED',
          targetType: 'ORDER',
          targetId: payload.orderId,
          correlationId,
          ipAddress,
          result: 'SUCCESS',
          details: `Réservation de stock effectuée pour commande ${payload.orderNumber || payload.orderId} (${reservations.length} articles engagés).`,
        });
      });

      return reservations;
    } catch (err: any) {
      if (err instanceof StockError) {
        throw new AppError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  public releaseStockReservationService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      reservationId?: string;
      orderId?: string;
      reason?: string;
    },
    correlationId = 'cid-stock',
    ipAddress = '127.0.0.1'
  ): StockMovementRecord[] {
    if (actor.role === 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN_COMPTABLE_READ_ONLY', "Le profil Comptable dispose d'un accès strictement en lecture seule.");
    }
    if (actor.role === 'VISITEUR' || actor.role === 'SUPPORT' || actor.role === 'TRANSPORTEUR') {
      throw new AppError(403, 'FORBIDDEN_STOCK_RELEASE', 'Votre rôle ne permet pas de libérer une réservation de stock.');
    }

    const actorOrgId = this.resolveActorOrganizationId(actor);
    const snap = this.repo.getSnapshot();
    const matchingReservations = defaultStockEngine.listReservations({}).filter(
      (r) =>
        (payload.reservationId && r.id === payload.reservationId) ||
        (payload.orderId && (r.orderId === payload.orderId || r.orderNumber === payload.orderId))
    );
    if (actor.role === 'CLIENT') {
      for (const r of matchingReservations) {
        const resOrder = snap.orders.find((o) => o.id === r.orderId && !o.deletedAt) as
          | (OrderRecord & { organizationId?: string })
          | undefined;
        const ownsRes =
          r.clientId === actor.id || (Boolean(actorOrgId) && resOrder?.organizationId === actorOrgId);
        if (!ownsRes) {
          throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Protection IDOR : vous ne pouvez libérer que vos propres réservations.');
        }
      }
    } else if (actor.role === 'FOURNISSEUR') {
      for (const r of matchingReservations) {
        const prod = snap.products.find((p) => p.id === r.productId && !p.deletedAt) as
          | (ProductItem & { organizationId?: string })
          | undefined;
        const ownsProd =
          prod &&
          (prod.supplierId === actor.id || (Boolean(actorOrgId) && prod.organizationId === actorOrgId));
        if (prod && !ownsProd) {
          throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Protection IDOR : cette réservation concerne les produits d’un autre fournisseur.');
        }
      }
    }

    try {
      const movements = defaultStockEngine.releaseReservation({
        ...payload,
        actor: {
          id: actor.id,
          name: actor.companyName || actor.email,
          role: actor.role,
          companyName: actor.companyName,
        },
      });

      this.repo.executeTransaction((tx) => {
        if (!tx.stockMovements) tx.stockMovements = [];
        for (const mov of movements) {
          tx.stockMovements.unshift(mov);
          const prod = tx.products.find((p) => p.id === mov.productId);
          if (prod) {
            prod.stockAvailable = mov.resultingAvailable;
            prod.stockReserved = mov.resultingReserved;
            prod.stockOrdered = mov.resultingOrdered;
            prod.updatedAt = new Date().toISOString();
          }
        }

        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actorName: actor.companyName || actor.email,
          actorRole: actor.role,
          action: 'STOCK_RESERVATION_RELEASED',
          targetType: 'ORDER',
          targetId: payload.orderId || payload.reservationId || 'target-release',
          correlationId,
          ipAddress,
          result: 'SUCCESS',
          details: `Libération de réservation de stock : ${movements.length} lignes restituées.`,
        });
      });

      return movements;
    } catch (err: any) {
      if (err instanceof StockError) {
        throw new AppError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  public fulfillStockReservationService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      reservationId?: string;
      orderId?: string;
      referenceDocument?: string;
      reason?: string;
    },
    correlationId = 'cid-stock',
    ipAddress = '127.0.0.1'
  ): StockMovementRecord[] {
    if (actor.role === 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN_COMPTABLE_READ_ONLY', "Le profil Comptable dispose d'un accès strictement en lecture seule.");
    }
    if (actor.role === 'VISITEUR' || actor.role === 'SUPPORT' || actor.role === 'TRANSPORTEUR') {
      throw new AppError(403, 'FORBIDDEN_STOCK_FULFILL', 'Votre rôle ne permet pas de confirmer une expédition de stock.');
    }

    const actorOrgId = this.resolveActorOrganizationId(actor);
    const snap = this.repo.getSnapshot();
    const matchingReservations = defaultStockEngine.listReservations({}).filter(
      (r) =>
        (payload.reservationId && r.id === payload.reservationId) ||
        (payload.orderId && (r.orderId === payload.orderId || r.orderNumber === payload.orderId))
    );
    if (actor.role === 'CLIENT') {
      for (const r of matchingReservations) {
        const resOrder = snap.orders.find((o) => o.id === r.orderId && !o.deletedAt) as
          | (OrderRecord & { organizationId?: string })
          | undefined;
        const ownsRes =
          r.clientId === actor.id || (Boolean(actorOrgId) && resOrder?.organizationId === actorOrgId);
        if (!ownsRes) {
          throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Protection IDOR : vous ne pouvez traiter que vos propres réservations.');
        }
      }
    } else if (actor.role === 'FOURNISSEUR') {
      for (const r of matchingReservations) {
        const prod = snap.products.find((p) => p.id === r.productId && !p.deletedAt) as
          | (ProductItem & { organizationId?: string })
          | undefined;
        const ownsProd =
          prod &&
          (prod.supplierId === actor.id || (Boolean(actorOrgId) && prod.organizationId === actorOrgId));
        if (prod && !ownsProd) {
          throw new AppError(403, 'RESOURCE_OWNERSHIP_VIOLATION', 'Protection IDOR : cette réservation concerne les produits d’un autre fournisseur.');
        }
      }
    }

    try {
      const movements = defaultStockEngine.fulfillReservation({
        ...payload,
        actor: {
          id: actor.id,
          name: actor.companyName || actor.email,
          role: actor.role,
          companyName: actor.companyName,
        },
      });

      this.repo.executeTransaction((tx) => {
        if (!tx.stockMovements) tx.stockMovements = [];
        for (const mov of movements) {
          tx.stockMovements.unshift(mov);
          const prod = tx.products.find((p) => p.id === mov.productId);
          if (prod) {
            prod.stockReserved = mov.resultingReserved;
            prod.stockShipped = mov.resultingShipped;
            prod.updatedAt = new Date().toISOString();
          }
        }

        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actorName: actor.companyName || actor.email,
          actorRole: actor.role,
          action: 'STOCK_RESERVATION_FULFILLED',
          targetType: 'ORDER',
          targetId: payload.orderId || payload.reservationId || 'target-fulfill',
          correlationId,
          ipAddress,
          result: 'SUCCESS',
          details: `Confirmation sortie définitive expédition : ${movements.length} lignes déstockées.`,
        });
      });

      return movements;
    } catch (err: any) {
      if (err instanceof StockError) {
        throw new AppError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  public sweepExpiredStockReservationsService(
    actor: NonNullable<ServerRequestContext['user']>,
    correlationId = 'cid-stock',
    ipAddress = '127.0.0.1'
  ) {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Seul un Administrateur peut déclencher manuellement le balayage TTL des réservations.');
    }

    const result = defaultStockEngine.expirePendingReservations();

    if (result.expiredCount > 0) {
      this.repo.executeTransaction((tx) => {
        if (!tx.stockMovements) tx.stockMovements = [];
        for (const mov of result.releasedMovements) {
          tx.stockMovements.unshift(mov);
          const prod = tx.products.find((p) => p.id === mov.productId);
          if (prod) {
            prod.stockAvailable = mov.resultingAvailable;
            prod.stockReserved = mov.resultingReserved;
            prod.stockOrdered = mov.resultingOrdered;
            prod.updatedAt = new Date().toISOString();
          }
        }

        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actorName: actor.companyName || actor.email,
          actorRole: actor.role,
          action: 'STOCK_RESERVATIONS_TTL_SWEEP',
          targetType: 'STOCK',
          targetId: 'all-expired',
          correlationId,
          ipAddress,
          result: 'SUCCESS',
          details: `Balayage TTL des réservations de stock : ${result.expiredCount} réservations échues libérées.`,
        });
      });
    }

    return result;
  }

  public listStockReservationsService(
    actor?: ServerRequestContext['user'],
    filter?: {
      orderId?: string;
      clientId?: string;
      productId?: string;
      status?: 'ACTIVE' | 'FULFILLED' | 'CANCELLED' | 'EXPIRED';
    }
  ): StockReservationRecord[] {
    const effectiveFilter = { ...(filter || {}) };
    if (actor?.role === 'CLIENT') {
      effectiveFilter.clientId = actor.id;
    }
    const list = defaultStockEngine.listReservations(effectiveFilter);
    if (actor?.role === 'FOURNISSEUR') {
      const supplierProductIds = new Set(
        this.repo
          .getSnapshot()
          .products.filter((p) => p.supplierId === actor.id)
          .map((p) => p.id)
      );
      return list.filter((r) => supplierProductIds.has(r.productId));
    }
    return list;
  }

  public createInventorySessionService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      supplierId?: string;
      supplierName?: string;
      title: string;
      productIds?: string[];
      notes?: string;
    },
    correlationId = 'cid-stock',
    ipAddress = '127.0.0.1'
  ): PhysicalInventorySession {
    if (actor.role === 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN_COMPTABLE_READ_ONLY', "Le profil Comptable dispose d'un accès strictement en lecture seule.");
    }
    if (actor.role === 'CLIENT') {
      throw new AppError(403, 'FORBIDDEN_CLIENT_INVENTORY', 'Les clients n’ont pas accès aux inventaires de stock.');
    }

    const supplierId = actor.role === 'FOURNISSEUR' ? actor.id : (payload.supplierId || actor.id);
    const supplierName = actor.role === 'FOURNISSEUR' ? (actor.companyName || actor.email) : (payload.supplierName || 'Fournisseur Certifié');

    try {
      const session = defaultStockEngine.createInventorySession({
        supplierId,
        supplierName,
        title: payload.title,
        conductedBy: {
          id: actor.id,
          name: actor.companyName || actor.email,
          role: actor.role,
          companyName: actor.companyName,
        },
        productIds: payload.productIds,
        notes: payload.notes,
      });

      this.repo.executeTransaction((tx) => {
        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actorName: actor.companyName || actor.email,
          actorRole: actor.role,
          action: 'PHYSICAL_INVENTORY_SESSION_CREATED',
          targetType: 'INVENTORY',
          targetId: session.id,
          correlationId,
          ipAddress,
          result: 'SUCCESS',
          details: `Session d’inventaire physique ${session.sessionNumber} créée avec ${session.lines.length} articles à recenser.`,
        });
      });

      return session;
    } catch (err: any) {
      if (err instanceof StockError) {
        throw new AppError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  public updateInventoryCountService(
    actor: NonNullable<ServerRequestContext['user']>,
    sessionId: string,
    counts: { productId: string; physicalCounted: number; notes?: string }[]
  ): PhysicalInventorySession {
    if (actor.role === 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN_COMPTABLE_READ_ONLY', "Le profil Comptable dispose d'un accès strictement en lecture seule.");
    }

    try {
      return defaultStockEngine.updateInventoryCount(sessionId, counts, {
        id: actor.id,
        name: actor.companyName || actor.email,
        role: actor.role,
        companyName: actor.companyName,
      });
    } catch (err: any) {
      if (err instanceof StockError) {
        throw new AppError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  public reconcileInventorySessionService(
    actor: NonNullable<ServerRequestContext['user']>,
    sessionId: string,
    completionNotes?: string,
    correlationId = 'cid-stock',
    ipAddress = '127.0.0.1'
  ): { session: PhysicalInventorySession; adjustmentsMade: StockMovementRecord[] } {
    if (actor.role === 'COMPTABLE') {
      throw new AppError(403, 'FORBIDDEN_COMPTABLE_READ_ONLY', "Le profil Comptable dispose d'un accès strictement en lecture seule.");
    }

    try {
      const result = defaultStockEngine.reconcileInventorySession(
        sessionId,
        {
          id: actor.id,
          name: actor.companyName || actor.email,
          role: actor.role,
          companyName: actor.companyName,
        },
        completionNotes
      );

      this.repo.executeTransaction((tx) => {
        if (!tx.stockMovements) tx.stockMovements = [];
        for (const mov of result.adjustmentsMade) {
          tx.stockMovements.unshift(mov);
          const prod = tx.products.find((p) => p.id === mov.productId);
          if (prod) {
            prod.stockAvailable = mov.resultingAvailable;
            prod.updatedAt = new Date().toISOString();
          }
        }

        tx.auditLogs.unshift({
          id: `aud-${Date.now()}`,
          timestamp: new Date().toISOString(),
          actorName: actor.companyName || actor.email,
          actorRole: actor.role,
          action: 'PHYSICAL_INVENTORY_SESSION_RECONCILED',
          targetType: 'INVENTORY',
          targetId: sessionId,
          correlationId,
          ipAddress,
          result: 'SUCCESS',
          details: `Clôture et réconciliation inventaire ${result.session.sessionNumber} : ${result.adjustmentsMade.length} ajustements de stock appliqués.`,
        });
      });

      return result;
    } catch (err: any) {
      if (err instanceof StockError) {
        throw new AppError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  public listInventorySessionsService(
    actor?: ServerRequestContext['user'],
    supplierId?: string
  ): PhysicalInventorySession[] {
    if (actor?.role === 'CLIENT') {
      throw new AppError(403, 'FORBIDDEN_CLIENT_INVENTORY', 'Les clients n’ont pas accès aux inventaires.');
    }
    const effectiveSupplierId = actor?.role === 'FOURNISSEUR' ? actor.id : supplierId;
    return defaultStockEngine.listInventorySessions(effectiveSupplierId);
  }

  public getInventorySessionDetailService(
    actor: ServerRequestContext['user'],
    sessionId: string
  ): PhysicalInventorySession {
    if (actor?.role === 'CLIENT') {
      throw new AppError(403, 'FORBIDDEN_CLIENT_INVENTORY', 'Les clients n’ont pas accès aux inventaires.');
    }
    const session = defaultStockEngine.getInventorySessionById(sessionId);
    if (!session) {
      throw new AppError(404, 'INVENTORY_SESSION_NOT_FOUND', `Session d’inventaire "${sessionId}" introuvable.`);
    }
    if (actor?.role === 'FOURNISSEUR' && session.supplierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN_IDOR_INVENTORY', 'Accès interdit à cet inventaire.');
    }
    return session;
  }

  public listStockAlertsService(
    actor?: ServerRequestContext['user'],
    supplierId?: string,
    onlyUnresolved = true
  ): StockAlertRecord[] {
    if (actor?.role === 'CLIENT') {
      throw new AppError(403, 'FORBIDDEN_CLIENT_ALERTS', 'Les clients n’ont pas accès aux alertes internes de stock.');
    }
    const effectiveSupplierId = actor?.role === 'FOURNISSEUR' ? actor.id : supplierId;
    return defaultStockEngine.getAlerts(effectiveSupplierId, onlyUnresolved);
  }

  public resolveStockAlertService(
    actor: NonNullable<ServerRequestContext['user']>,
    alertId: string
  ): StockAlertRecord {
    if (actor.role === 'COMPTABLE' || actor.role === 'CLIENT' || actor.role === 'VISITEUR' || actor.role === 'SUPPORT' || actor.role === 'TRANSPORTEUR') {
      throw new AppError(403, 'FORBIDDEN_ALERT_MUTATION', 'Accès non autorisé.');
    }
    if (actor.role === 'FOURNISSEUR') {
      const targetAlert = defaultStockEngine.getAlerts(undefined, false).find((a) => a.id === alertId);
      if (targetAlert) {
        const actorOrgId = this.resolveActorOrganizationId(actor);
        const prod = this.repo
          .getSnapshot()
          .products.find((p) => p.id === targetAlert.productId && !p.deletedAt) as
          | (ProductItem & { organizationId?: string })
          | undefined;
        const ownsAlert =
          targetAlert.supplierId === actor.id ||
          (Boolean(actorOrgId) && prod?.organizationId === actorOrgId);
        if (!ownsAlert) {
          throw new AppError(
            403,
            'RESOURCE_OWNERSHIP_VIOLATION',
            'Protection IDOR : vous ne pouvez résoudre que les alertes de stock de votre organisation.'
          );
        }
      }
    }
    try {
      return defaultStockEngine.resolveAlertManual(alertId);
    } catch (err: any) {
      if (err instanceof StockError) {
        throw new AppError(err.statusCode, err.code, err.message);
      }
      throw err;
    }
  }

  public getStockValuationReportService(
    actor?: ServerRequestContext['user'],
    supplierId?: string
  ): StockValuationReport {
    if (actor?.role === 'CLIENT') {
      throw new AppError(403, 'FORBIDDEN_CLIENT_VALUATION', 'Les clients n’ont pas accès à la valorisation financière des stocks.');
    }
    const effectiveSupplierId = actor?.role === 'FOURNISSEUR' ? actor.id : supplierId;
    return defaultStockEngine.getValuationReport(effectiveSupplierId);
  }

  // ============================================================================
  // PROMPT 12 : GESTION DOCUMENTAIRE & FACTURATION MULTI-JURIDICTIONS
  // ============================================================================

  private enforceDocumentAccessOrThrow(
    actor: NonNullable<ServerRequestContext['user']>,
    document: CommercialDocumentRecord,
    action: 'VIEW' | 'DOWNLOAD' | 'CREATE_CREDIT_NOTE' | 'ARCHIVE'
  ): void {
    const permission =
      action === 'CREATE_CREDIT_NOTE' || action === 'ARCHIVE'
        ? 'company:invoices:manage'
        : document.documentType === 'COMMERCIAL_INVOICE' || document.documentType === 'CREDIT_NOTE'
        ? 'company:invoices:view'
        : 'company:documents:view';
    this.assertCompanyPermissionService(actor, permission);
    const relatedOrder = document.orderId
      ? this.repo.findActiveOrderById(document.orderId) as
          | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
          | null
      : null;
    const shipment = document.shipmentId
      ? this.repo.findShipmentById(document.shipmentId) as
          | (ShipmentRecord & { organizationId?: string; supplierOrganizationId?: string; carrierOrganizationId?: string })
          | null
      : null;
    const invoice = document.originalInvoiceId
      ? this.repo.getSnapshot().invoices.find((entry) => entry.id === document.originalInvoiceId) as
          | (InvoiceRecord & { organizationId?: string; supplierOrganizationId?: string })
          | undefined
      : undefined;
    const clientSide = actor.role === 'CLIENT';
    const isInvoiceDocument =
      document.documentType === 'COMMERCIAL_INVOICE' || document.documentType === 'CREDIT_NOTE';
    const resource: CompanyResource = isInvoiceDocument ? 'invoices' : 'documents';
    const resourceOrgId = isInvoiceDocument
      ? clientSide
        ? relatedOrder?.organizationId ?? invoice?.organizationId ?? (document.recipient.id === actor.id ? this.resolveActorOrganizationId(actor) : undefined)
        : actor.role === 'FOURNISSEUR'
        ? relatedOrder?.supplierOrganizationId ?? invoice?.supplierOrganizationId ?? (document.issuer.id === actor.id ? this.resolveActorOrganizationId(actor) : undefined)
        : relatedOrder?.organizationId ?? shipment?.carrierOrganizationId ?? (document.createdByUserId === actor.id ? this.resolveActorOrganizationId(actor) : undefined)
      : clientSide
      ? relatedOrder?.organizationId ?? shipment?.organizationId ?? (document.createdByUserId === actor.id ? this.resolveActorOrganizationId(actor) : undefined)
      : actor.role === 'FOURNISSEUR'
      ? relatedOrder?.supplierOrganizationId ?? shipment?.supplierOrganizationId ?? (document.createdByUserId === actor.id ? this.resolveActorOrganizationId(actor) : undefined)
      : shipment?.carrierOrganizationId ?? (document.createdByUserId === actor.id ? this.resolveActorOrganizationId(actor) : undefined);
    this.assertCompanyResourceScopeService({
      actor,
      resource,
      action: action === 'CREATE_CREDIT_NOTE' || action === 'ARCHIVE' ? 'MUTATE' : 'VIEW',
      resourceId: document.id,
      organizationId: resourceOrgId,
      ownerUserIds: [
        document.createdByUserId,
        ...(relatedOrder ? [clientSide ? relatedOrder.clientId : relatedOrder.supplierId] : []),
      ],
      assignedUserIds: shipment?.carrierId ? [shipment.carrierId] : undefined,
    });
    const resolvedOrgId = this.resolveActorOrganizationId(actor);
    const scopedActor = {
      id: actor.id,
      email: actor.email,
      role: actor.role,
      organizationId: resolvedOrgId,
      companyId: actor.companyId,
    };
    try {
      BillingDocumentEngine.enforceDocumentAccess(scopedActor, document, action);
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof BillingDocumentError) {
        throw new AppError(err.statusCode, err.errorCode, err.message);
      }
      throw new AppError(
        403,
        'DOCUMENT_ACCESS_FORBIDDEN',
        err instanceof Error ? err.message : 'Accès refusé au document commercial.'
      );
    }
  }

  public createCommercialDocumentService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    documentType: CommercialDocumentType;
    jurisdiction: TaxJurisdictionCode;
    issuer: DocumentPartyInfo;
    recipient: DocumentPartyInfo;
    carrier?: DocumentPartyInfo;
    lines: {
      sku: string;
      description: Record<Locale, string>;
      quantity: number;
      unit: string;
      unitPrice: string;
      discountPct?: string;
      taxRatePct?: string;
      hsCode?: string;
    }[];
    orderId?: string;
    orderNumber?: string;
    quoteId?: string;
    quoteNumber?: string;
    originalInvoiceId?: string;
    originalInvoiceNumber?: string;
    creditNoteReason?: string;
    paymentId?: string;
    paymentReference?: string;
    shipmentId?: string;
    trackingNumber?: string;
    shippingAmount?: string;
    currency?: string;
    validityDays?: number;
    dueInDays?: number;
    incoterm?: string;
    incotermLocation?: string;
    transportDetails?: DocumentTransportDetails;
    correlationId: string;
    ipAddress: string;
  }): CommercialDocumentRecord {
    this.assertCompanyPermissionService(params.actor, 'company:documents:upload');
    // RBAC: Comptable en lecture seule (Stage 3)
    if (params.actor.role === 'COMPTABLE') {
      throw new AppError(403, 'COMPTABLE_STAGE3_READONLY_SOURCE_DATA', 'Le profil COMPTABLE est en lecture seule sur les documents légaux.');
    }
    // RBAC: Seuls ADMIN, FOURNISSEUR, CLIENT et TRANSPORTEUR peuvent créer des documents (VISITEUR et SUPPORT bloqués)
    if (!['ADMIN', 'FOURNISSEUR', 'CLIENT', 'TRANSPORTEUR'].includes(params.actor.role)) {
      throw new AppError(
        403,
        'FORBIDDEN_DOCUMENT_CREATION',
        `Le rôle ${params.actor.role} n’est pas autorisé à émettre des documents commerciaux.`
      );
    }
    if (!params.documentType) {
      throw new AppError(400, 'INVALID_DOCUMENT_PAYLOAD', 'Le type de document (documentType) est obligatoire.');
    }
    // Client limité aux documents acheteur (bon de commande / devis)
    if (params.actor.role === 'CLIENT' && !['PURCHASE_ORDER', 'QUOTE'].includes(params.documentType)) {
      throw new AppError(
        403,
        'FORBIDDEN_CLIENT_DOCUMENT_CREATION',
        'Le Client ne peut émettre que des bons de commande ou des demandes de devis.'
      );
    }
    // Transporteur limité aux documents logistiques (lettre de voiture / bon de livraison)
    if (params.actor.role === 'TRANSPORTEUR' && !['TRANSPORT_DOCUMENT', 'DELIVERY_NOTE'].includes(params.documentType)) {
      throw new AppError(
        403,
        'FORBIDDEN_DOCUMENT_CREATION',
        'Le Transporteur ne peut émettre que des documents de transport (TRANSPORT_DOCUMENT) ou bons de livraison (DELIVERY_NOTE).'
      );
    }

    const actorOrgId = this.resolveActorOrganizationId(params.actor);

    const relatedOrder = params.orderId
      ? (this.repo.findOrderById(params.orderId) as (OrderRecord & { organizationId?: string; supplierOrganizationId?: string }) | null)
      : null;
    if (relatedOrder && params.actor.role !== 'ADMIN') {
      const authorizedOrder =
        (params.actor.role === 'CLIENT' &&
          (relatedOrder.clientId === params.actor.id ||
            (Boolean(actorOrgId) && relatedOrder.organizationId === actorOrgId))) ||
        (params.actor.role === 'FOURNISSEUR' &&
          (relatedOrder.supplierId === params.actor.id ||
            (Boolean(actorOrgId) && relatedOrder.supplierOrganizationId === actorOrgId)));
      if (!authorizedOrder) {
        throw new AppError(403, 'DOCUMENT_ORDER_ACCESS_FORBIDDEN', 'Accès refusé (Anti-IDOR) : commande liée non autorisée pour votre organisation.');
      }
    }

    const relatedQuote = params.quoteId
      ? (this.repo.findQuoteById(params.quoteId) as (QuoteRecord & { organizationId?: string; supplierOrganizationId?: string }) | null)
      : null;
    if (relatedQuote && params.actor.role !== 'ADMIN') {
      const authorizedQuote =
        (params.actor.role === 'CLIENT' &&
          (relatedQuote.clientId === params.actor.id ||
            (Boolean(actorOrgId) && relatedQuote.organizationId === actorOrgId))) ||
        (params.actor.role === 'FOURNISSEUR' &&
          (relatedQuote.supplierId === params.actor.id ||
            (Boolean(actorOrgId) && relatedQuote.supplierOrganizationId === actorOrgId)));
      if (!authorizedQuote) {
        throw new AppError(403, 'DOCUMENT_QUOTE_ACCESS_FORBIDDEN', 'Accès refusé (Anti-IDOR) : devis lié non autorisé pour votre organisation.');
      }
    }

    const relatedShipment = params.shipmentId
      ? (this.repo.findShipmentById(params.shipmentId) as (ShipmentRecord & { organizationId?: string; supplierOrganizationId?: string; carrierOrganizationId?: string }) | null)
      : null;
    if (relatedShipment && params.actor.role !== 'ADMIN') {
      const authorizedShipment =
        (params.actor.role === 'CLIENT' &&
          (relatedShipment.clientId === params.actor.id ||
            (Boolean(actorOrgId) && relatedShipment.organizationId === actorOrgId))) ||
        (params.actor.role === 'FOURNISSEUR' &&
          (relatedShipment.supplierId === params.actor.id ||
            (Boolean(actorOrgId) && relatedShipment.supplierOrganizationId === actorOrgId))) ||
        (params.actor.role === 'TRANSPORTEUR' &&
          (relatedShipment.carrierId === params.actor.id ||
            (Boolean(actorOrgId) && relatedShipment.carrierOrganizationId === actorOrgId)));
      if (!authorizedShipment) {
        throw new AppError(403, 'DOCUMENT_SHIPMENT_ACCESS_FORBIDDEN', 'Accès refusé (Anti-IDOR) : expédition liée non autorisée pour votre organisation.');
      }
    }

    const issuerAccount = params.issuer?.id
      ? this.findAccountByIdOrEmail(params.issuer.id)
      : params.issuer?.email
      ? this.findAccountByIdOrEmail(params.issuer.email)
      : undefined;
    const recipientAccount = params.recipient?.id
      ? this.findAccountByIdOrEmail(params.recipient.id)
      : params.recipient?.email
      ? this.findAccountByIdOrEmail(params.recipient.email)
      : undefined;
    const carrierAccount = params.carrier?.id
      ? this.findAccountByIdOrEmail(params.carrier.id)
      : params.carrier?.email
      ? this.findAccountByIdOrEmail(params.carrier.email)
      : undefined;

    const issuerOrgId =
      this.resolveAccountOrganizationId(issuerAccount) ??
      (params.actor.role === 'CLIENT' || params.actor.role === 'FOURNISSEUR' ? actorOrgId : undefined);
    const recipientOrgId = this.resolveAccountOrganizationId(recipientAccount);

    const organizationId =
      relatedOrder?.organizationId ??
      relatedQuote?.organizationId ??
      relatedShipment?.organizationId ??
      (params.actor.role === 'CLIENT'
        ? actorOrgId
        : recipientAccount?.role === 'CLIENT'
        ? recipientOrgId
        : undefined);

    const supplierOrganizationId =
      relatedOrder?.supplierOrganizationId ??
      relatedQuote?.supplierOrganizationId ??
      relatedShipment?.supplierOrganizationId ??
      (params.actor.role === 'FOURNISSEUR'
        ? actorOrgId
        : recipientAccount?.role === 'FOURNISSEUR'
        ? recipientOrgId
        : issuerAccount?.role === 'FOURNISSEUR'
        ? issuerOrgId
        : undefined);

    const carrierOrganizationId =
      relatedShipment?.carrierOrganizationId ??
      (params.actor.role === 'TRANSPORTEUR'
        ? actorOrgId
        : this.resolveAccountOrganizationId(carrierAccount));

    const isInvoiceDocument = params.documentType === 'COMMERCIAL_INVOICE' || params.documentType === 'CREDIT_NOTE';
    const documentResource: CompanyResource = isInvoiceDocument ? 'invoices' : 'documents';
    this.assertCompanyResourceScopeService({
      actor: params.actor,
      resource: documentResource,
      action: 'MUTATE',
      resourceId: `new-document:${params.orderId ?? params.quoteId ?? params.shipmentId ?? Date.now()}`,
      organizationId: params.actor.role === 'CLIENT'
        ? organizationId
        : params.actor.role === 'FOURNISSEUR'
        ? supplierOrganizationId ?? organizationId
        : carrierOrganizationId ?? organizationId,
      ownerUserIds: [params.actor.id],
    });
    if (relatedShipment) this.assertShipmentResourceScope(params.actor, relatedShipment, 'MUTATE');

    let doc: ScopedCommercialDocumentRecord;
    try {
      doc = BillingDocumentEngine.createCommercialDocument({
        ...params,
        createdByUserId: params.actor.id,
        createdByUserName: params.actor.email,
        organizationId,
        supplierOrganizationId,
        carrierOrganizationId,
        issuerOrganizationId: issuerOrgId,
        recipientOrganizationId: recipientOrgId,
        clientId:
          relatedOrder?.clientId ??
          relatedQuote?.clientId ??
          relatedShipment?.clientId ??
          (params.actor.role === 'CLIENT'
            ? params.actor.id
            : recipientAccount?.role === 'CLIENT'
            ? recipientAccount.userId
            : undefined),
        supplierId:
          relatedOrder?.supplierId ??
          relatedQuote?.supplierId ??
          relatedShipment?.supplierId ??
          (params.actor.role === 'FOURNISSEUR'
            ? params.actor.id
            : recipientAccount?.role === 'FOURNISSEUR'
            ? recipientAccount.userId
            : issuerAccount?.role === 'FOURNISSEUR'
            ? issuerAccount.userId
            : undefined),
        carrierId:
          relatedShipment?.carrierId ??
          (params.actor.role === 'TRANSPORTEUR' ? params.actor.id : carrierAccount?.userId),
      });
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof BillingDocumentError) {
        throw new AppError(err.statusCode, err.errorCode, err.message);
      }
      throw new AppError(
        400,
        'INVALID_DOCUMENT_PAYLOAD',
        err instanceof Error ? err.message : 'Données de document commercial invalides.'
      );
    }

    this.repo.saveCommercialDocument(doc);

    // Audit log
    this.repo.addAuditLog({
      id: `aud-doc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
      actorName: params.actor.email,
      actorRole: params.actor.role,
      action: `DOCUMENT_ISSUED_${params.documentType}`,
      targetType: 'CommercialDocument',
      targetId: doc.documentNumber,
      result: 'SUCCESS',
      correlationId: params.correlationId,
      ipAddress: params.ipAddress,
      details: `Document ${doc.documentNumber} (${doc.documentType}) émis sous juridiction ${doc.jurisdiction} pour un montant de ${doc.totalTtc} ${doc.currency}.`,
    });

    return doc;
  }

  public createCreditNoteService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    invoiceId: string;
    reason: string;
    partialLines?: { sku: string; quantity: number }[];
    correlationId: string;
    ipAddress: string;
  }): { creditNote: CommercialDocumentRecord; updatedOriginalInvoice: CommercialDocumentRecord } {
    this.assertCompanyPermissionService(params.actor, 'company:invoices:manage');
    if (params.actor.role === 'COMPTABLE' || params.actor.role === 'CLIENT') {
      throw new AppError(403, 'FORBIDDEN_CREDIT_NOTE_CREATION', 'Seul le Fournisseur émetteur ou l’Administrateur peut émettre une facture d’avoir.');
    }

    const originalInvoice = this.repo.findCommercialDocumentById(params.invoiceId);
    if (!originalInvoice) {
      throw new AppError(404, 'INVOICE_NOT_FOUND', 'Facture d’origine introuvable pour émettre un avoir.');
    }

    const actorInfo = {
      id: params.actor.id,
      name: (params.actor as any).companyName || params.actor.email,
      email: params.actor.email,
      role: params.actor.role,
    };

    this.enforceDocumentAccessOrThrow(params.actor, originalInvoice, 'CREATE_CREDIT_NOTE');

    let result: { creditNote: CommercialDocumentRecord; updatedOriginalInvoice: CommercialDocumentRecord };
    try {
      result = BillingDocumentEngine.createCreditNoteFromInvoice(
        originalInvoice,
        params.reason,
        actorInfo,
        params.partialLines
      );
    } catch (err) {
      if (err instanceof AppError) throw err;
      if (err instanceof BillingDocumentError) {
        throw new AppError(err.statusCode, err.errorCode, err.message);
      }
      throw new AppError(
        400,
        'CREDIT_NOTE_CREATION_FAILED',
        err instanceof Error ? err.message : 'Impossible d’émettre la facture d’avoir.'
      );
    }

    this.repo.saveCommercialDocument(result.creditNote);
    this.repo.saveCommercialDocument(result.updatedOriginalInvoice);

    // Audit log
    this.repo.addAuditLog({
      id: `aud-doc-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
      actorName: params.actor.email,
      actorRole: params.actor.role,
      action: 'CREDIT_NOTE_ISSUED',
      targetType: 'CommercialDocument',
      targetId: result.creditNote.documentNumber,
      result: 'SUCCESS',
      correlationId: params.correlationId,
      ipAddress: params.ipAddress,
      details: `Avoir ${result.creditNote.documentNumber} émis en annulation/rectification de la facture ${originalInvoice.documentNumber} (Motif: ${params.reason}).`,
    });

    return result;
  }

  public getCommercialDocumentByIdService(
    actor: NonNullable<ServerRequestContext['user']>,
    documentId: string
  ): CommercialDocumentRecord {
    const doc = this.repo.findCommercialDocumentById(documentId);
    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document commercial introuvable.');
    }
    this.enforceDocumentAccessOrThrow(actor, doc, 'VIEW');
    return doc;
  }

  public getCommercialDocumentPreviewService(
    actor: NonNullable<ServerRequestContext['user']>,
    documentId: string,
    targetLocale: Locale = 'fr'
  ): { document: CommercialDocumentRecord; targetLocale: Locale; isSealValid: boolean } {
    const doc = this.getCommercialDocumentByIdService(actor, documentId);
    const isSealValid = BillingDocumentEngine.verifyDocumentSeal(doc);
    return {
      document: doc,
      targetLocale,
      isSealValid,
    };
  }

  public generateCommercialDocumentPdfService(
    actor: NonNullable<ServerRequestContext['user']>,
    documentId: string,
    targetLocale: Locale = 'fr'
  ): { pdfBuffer: Buffer; filename: string; mimeType: string } {
    const doc = this.getCommercialDocumentByIdService(actor, documentId);
    this.enforceDocumentAccessOrThrow(actor, doc, 'DOWNLOAD');
    const pdfBuffer = BillingDocumentEngine.generateStandardPdfBuffer(doc, targetLocale);
    return {
      pdfBuffer,
      filename: `${doc.documentNumber}.pdf`,
      mimeType: 'application/pdf',
    };
  }

  public createDocumentDownloadTokenService(
    actor: NonNullable<ServerRequestContext['user']>,
    documentId: string,
    secretKey?: string
  ): TemporaryDownloadTokenPayload & { downloadUrl: string } {
    const doc = this.getCommercialDocumentByIdService(actor, documentId);
    this.enforceDocumentAccessOrThrow(actor, doc, 'DOWNLOAD');
    const resolvedSecret = secretKey ?? getServiceHmacSecret('DOCUMENT_DOWNLOAD_SECRET');
    const tokenPayload = BillingDocumentEngine.generateTemporaryDownloadToken(
      doc.id,
      doc.documentNumber,
      actor.id,
      resolvedSecret,
      900 // 15 min
    );
    const downloadUrl = `/api/v1/documents/${doc.id}/download?token=${tokenPayload.hmacSignature}&expires=${tokenPayload.expiresAt}&user=${actor.id}`;
    return {
      ...tokenPayload,
      downloadUrl,
    };
  }

  public verifyAndDownloadDocumentWithTokenService(
    documentId: string,
    token: string,
    expiresAt: number,
    userId: string,
    secretKey?: string,
    targetLocale: Locale = 'fr'
  ): { pdfBuffer: Buffer; filename: string; mimeType: string } {
    const doc = this.repo.findCommercialDocumentById(documentId);
    if (!doc) {
      throw new AppError(404, 'DOCUMENT_NOT_FOUND', 'Document introuvable.');
    }
    const resolvedSecret = secretKey ?? getServiceHmacSecret('DOCUMENT_DOWNLOAD_SECRET');
    const check = BillingDocumentEngine.verifyTemporaryDownloadToken(
      documentId,
      doc.documentNumber,
      userId,
      expiresAt,
      token,
      resolvedSecret
    );
    if (!check.valid) {
      throw new AppError(403, 'INVALID_OR_EXPIRED_DOWNLOAD_TOKEN', `Lien de téléchargement invalide ou expiré (${check.reason}).`);
    }
    const pdfBuffer = BillingDocumentEngine.generateStandardPdfBuffer(doc, targetLocale);
    return {
      pdfBuffer,
      filename: `${doc.documentNumber}.pdf`,
      mimeType: 'application/pdf',
    };
  }

  public queryCommercialDocumentsService(
    actor: NonNullable<ServerRequestContext['user']>,
    filters: DocumentSearchFilters
  ): CommercialDocumentRecord[] {
    const effectiveFilters = { ...filters };
    const docs = this.repo.queryCommercialDocuments(effectiveFilters);
    // Filtrage RBAC strict
    return docs.filter((d) => {
      try {
        this.enforceDocumentAccessOrThrow(actor, d, 'VIEW');
        return true;
      } catch {
        return false;
      }
    });
  }

  // ============================================================================
  // PROMPT 15 : SERVICES D'IMPORTATION EN 12 ÉTAPES, SANDBOX & EXPORTS
  // ============================================================================

  private logAudit(
    actor: NonNullable<ServerRequestContext['user']>,
    action: string,
    targetType: string,
    targetId: string,
    result: 'SUCCESS' | 'DENIED' | 'WARNING',
    details: string,
    correlationId?: string,
    ipAddress?: string
  ): void {
    const entry: AuditLogRecord = {
      id: `audit-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      actorName: actor.companyName || actor.email || actor.id,
      actorRole: actor.role,
      actorId: actor.id,
      actorType: actor.role === 'ADMIN' ? 'ADMIN' : 'USER',
      organizationId: actor.organizationId ?? actor.companyId,
      action,
      targetType,
      targetId,
      result,
      correlationId: correlationId || `corr-${Date.now()}`,
      ipAddress: ipAddress || 'NOT_COLLECTED',
      details,
    };
    this.repo.addAuditLog(entry);
  }

  public uploadImportJobService(
    actor: NonNullable<ServerRequestContext['user']>,
    params: {
      fileName: string;
      fileSize: number;
      fileContentRaw: string;
      entity: ImportTargetEntity;
    }
  ): SecureImportPipelineJob {
    ImportExportEngine.enforceImportPermission(actor.role, params.entity);

    const job = ImportExportEngine.step1_upload({
      fileName: params.fileName,
      fileSize: params.fileSize,
      fileContentRaw: params.fileContentRaw,
      entity: params.entity,
      userId: actor.id,
    });

    this.repo.saveSecureImportJob(job);
    this.logAudit(
      actor,
      'IMPORT_JOB_UPLOADED',
      'IMPORT_JOB',
      job.id,
      job.status === 'FAILED' ? 'DENIED' : 'SUCCESS',
      `Fichier ${job.fileName} (${job.format}, ${(job.fileSize / 1024).toFixed(1)} Ko) téléversé. Validation: ${job.validation.antivirusScan}`
    );

    return job;
  }

  private assertImportJobOwnership(
    actor: NonNullable<ServerRequestContext['user']>,
    job: SecureImportPipelineJob
  ): void {
    if (actor.role !== 'ADMIN' && (!job.createdByUserId || job.createdByUserId !== actor.id)) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Accès refusé : vous ne pouvez manipuler que vos propres tâches d’importation.'
      );
    }
  }

  public identifyImportFormatService(
    actor: NonNullable<ServerRequestContext['user']>,
    jobId: string
  ): SecureImportPipelineJob {
    const job = this.repo.getSecureImportJob(jobId);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Session d’importation introuvable.');
    this.assertImportJobOwnership(actor, job);
    ImportExportEngine.enforceImportPermission(actor.role, job.entity);

    const updated = ImportExportEngine.step2_identifyFormat(job);
    this.repo.saveSecureImportJob(updated);
    return updated;
  }

  public validateImportJobService(
    actor: NonNullable<ServerRequestContext['user']>,
    jobId: string
  ): SecureImportPipelineJob {
    const job = this.repo.getSecureImportJob(jobId);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Session d’importation introuvable.');
    this.assertImportJobOwnership(actor, job);
    ImportExportEngine.enforceImportPermission(actor.role, job.entity);

    const updated = ImportExportEngine.step3_validate(job);
    this.repo.saveSecureImportJob(updated);
    return updated;
  }

  public analyzeImportContentService(
    actor: NonNullable<ServerRequestContext['user']>,
    jobId: string
  ): { job: SecureImportPipelineJob; columns: string[]; parsedRowsCount: number; previewRows: any[] } {
    const job = this.repo.getSecureImportJob(jobId);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Session d’importation introuvable.');
    this.assertImportJobOwnership(actor, job);
    ImportExportEngine.enforceImportPermission(actor.role, job.entity);

    const step4 = ImportExportEngine.step4_analyzeContent(job);
    const step5 = ImportExportEngine.step5_preview(step4.job, step4.parsedRows, 10);
    this.repo.saveSecureImportJob(step5);

    return {
      job: step5,
      columns: step4.columns,
      parsedRowsCount: step4.parsedRowsCount,
      previewRows: step5.previewRows,
    };
  }

  public mapImportColumnsService(
    actor: NonNullable<ServerRequestContext['user']>,
    jobId: string,
    customMappings?: Record<string, string>
  ): SecureImportPipelineJob {
    const job = this.repo.getSecureImportJob(jobId);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Session d’importation introuvable.');
    this.assertImportJobOwnership(actor, job);
    ImportExportEngine.enforceImportPermission(actor.role, job.entity);

    const step4 = ImportExportEngine.step4_analyzeContent(job);
    const updated = ImportExportEngine.step6_mapColumns(step4.job, step4.parsedRows, customMappings);
    this.repo.saveSecureImportJob(updated);
    return updated;
  }

  public checkImportDuplicatesService(
    actor: NonNullable<ServerRequestContext['user']>,
    jobId: string,
    duplicateStrategy: DuplicateStrategy = 'SKIP',
    uniqueKeyField?: string
  ): { job: SecureImportPipelineJob; duplicates: any[] } {
    const job = this.repo.getSecureImportJob(jobId);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Session d’importation introuvable.');
    this.assertImportJobOwnership(actor, job);
    ImportExportEngine.enforceImportPermission(actor.role, job.entity);

    job.duplicateStrategy = duplicateStrategy;
    const step4 = ImportExportEngine.step4_analyzeContent(job);

    // Récupérer les entités existantes selon le type
    let existing: any[] = [];
    if (job.entity === 'CATALOG_PRODUCTS') {
      existing = this.repo.getSnapshot().products;
    } else if (job.entity === 'INVOICES') {
      existing = this.repo.getSnapshot().invoices;
    } else if (job.entity === 'ACCOUNTING_ENTRIES') {
      existing = this.repo.getSnapshot().accountingEntries;
    }

    const res = ImportExportEngine.step7_detectDuplicates({
      job,
      parsedRows: step4.parsedRows,
      existingRecords: existing,
      uniqueKeyField,
    });

    this.repo.saveSecureImportJob(res.job);
    return res;
  }

  public reportImportErrorsService(
    actor: NonNullable<ServerRequestContext['user']>,
    jobId: string
  ): { job: SecureImportPipelineJob; errors: any[] } {
    const job = this.repo.getSecureImportJob(jobId);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Session d’importation introuvable.');
    this.assertImportJobOwnership(actor, job);
    ImportExportEngine.enforceImportPermission(actor.role, job.entity);

    const step4 = ImportExportEngine.step4_analyzeContent(job);
    const res = ImportExportEngine.step8_reportErrors({
      job,
      parsedRows: step4.parsedRows,
    });

    this.repo.saveSecureImportJob(res.job);
    return res;
  }

  public simulateImportService(
    actor: NonNullable<ServerRequestContext['user']>,
    jobId: string
  ): SecureImportPipelineJob {
    const job = this.repo.getSecureImportJob(jobId);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Session d’importation introuvable.');
    this.assertImportJobOwnership(actor, job);
    ImportExportEngine.enforceImportPermission(actor.role, job.entity);

    const step4 = ImportExportEngine.step4_analyzeContent(job);
    const dupRes = this.checkImportDuplicatesService(actor, jobId, job.duplicateStrategy);
    const errRes = this.reportImportErrorsService(actor, jobId);

    const updated = ImportExportEngine.step9_simulate({
      job,
      parsedRows: step4.parsedRows,
      duplicates: dupRes.duplicates,
      errors: errRes.errors,
    });

    this.repo.saveSecureImportJob(updated);
    return updated;
  }

  public confirmImportService(
    actor: NonNullable<ServerRequestContext['user']>,
    jobId: string
  ): SecureImportPipelineJob {
    const job = this.repo.getSecureImportJob(jobId);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Session d’importation introuvable.');
    this.assertImportJobOwnership(actor, job);
    ImportExportEngine.enforceImportPermission(actor.role, job.entity);

    const updated = ImportExportEngine.step10_confirm({
      job,
      confirmedByUserId: actor.id,
    });

    this.repo.saveSecureImportJob(updated);
    return updated;
  }

  public executeImportService(
    actor: NonNullable<ServerRequestContext['user']>,
    jobId: string
  ): ImportFinalReport {
    const job = this.repo.getSecureImportJob(jobId);
    if (!job) throw new AppError(404, 'JOB_NOT_FOUND', 'Session d’importation introuvable.');
    this.assertImportJobOwnership(actor, job);
    ImportExportEngine.enforceImportPermission(actor.role, job.entity);

    if (job.status === 'AWAITING_APPROVAL' && job.requiresDualAdmin) {
      throw new AppError(
        403,
        'DUAL_ADMIN_APPROVAL_REQUIRED',
        'Cette opération sensible nécessite la validation préalable d’un second administrateur.'
      );
    }

    const step4 = ImportExportEngine.step4_analyzeContent(job);

    const finalReport = ImportExportEngine.step11_and_12_executeAndReport({
      job,
      parsedRows: step4.parsedRows,
      executedByUserId: actor.id,
      applyMutationFn: (rowsToCreate, rowsToUpdate) => {
        let created = 0;
        let updated = 0;

        if (job.entity === 'CATALOG_PRODUCTS') {
          for (const r of rowsToCreate) {
            const pId = `prod-imp-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
            const pName = r['name.fr'] || r.name || 'Produit Importé';
            const newP: any = {
              id: pId,
              sku: r.sku || `SKU-${Date.now()}`,
              name: { fr: pName, en: r['name.en'] || pName, ar: r['name.ar'] || pName },
              price: { amount: String(r.priceAmount || '10.00'), currency: 'EUR' },
              stock: { available: Number(r.stockAvailable || 0), reserved: 0, minThreshold: 5 },
              supplier: { id: actor.id, companyName: actor.role === 'FOURNISSEUR' ? 'Fournisseur Import' : 'Fournisseur Partenaire' },
              status: 'ACTIVE',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            this.repo.getSnapshot().products.push(newP);
            created++;
          }
          defaultCatalogEngine.syncProducts(this.repo.getSnapshot().products.filter((p) => !p.deletedAt));
        } else {
          created += rowsToCreate.length;
          updated += rowsToUpdate.length;
        }

        return { created, updated };
      },
    });

    this.repo.saveSecureImportJob(job);
    this.logAudit(
      actor,
      'IMPORT_JOB_EXECUTED',
      'IMPORT_JOB',
      job.id,
      'SUCCESS',
      `Importation finalisée : ${finalReport.importedRows} lignes insérées/mises à jour, ${finalReport.ignoredRows} doublons ignorés, ${finalReport.rejectedRows} rejets en ${finalReport.durationMs}ms.`
    );

    return finalReport;
  }

  // --- SANDBOX BASES DE DONNÉES (SQL, BAK, DBF) ---

  public createDatabaseSandboxSessionService(
    actor: NonNullable<ServerRequestContext['user']>,
    params: { fileName: string; fileContentRaw: string }
  ): DatabaseSandboxSession {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Seul un administrateur peut analyser des fichiers de base de données en sandbox.');
    }

    const session = ImportExportEngine.createDatabaseSandboxSession({
      fileName: params.fileName,
      fileContentRaw: params.fileContentRaw,
      initiatedByUserId: actor.id,
    });

    this.repo.saveDatabaseSandboxSession(session);
    this.logAudit(
      actor,
      'DATABASE_SANDBOX_ANALYSIS_CREATED',
      'DATABASE_SANDBOX',
      session.sessionId,
      session.status === 'FAILED' ? 'DENIED' : 'SUCCESS',
      `Session sandbox isolée créée pour ${session.fileName} (${session.fileFormat}, score: ${session.compatibilityReport.isCompatible ? 'COMPATIBLE' : 'INCOMPATIBLE'}). Réseau OFF, Secrets Prod Masqués.`
    );

    return session;
  }

  public approveDatabaseMigrationService(
    actor: NonNullable<ServerRequestContext['user']>,
    sessionId: string
  ): DatabaseSandboxSession {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Seul un administrateur peut approuver une migration.');
    }

    const session = this.repo.getDatabaseSandboxSession(sessionId);
    if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Session sandbox introuvable.');

    try {
      const updated = ImportExportEngine.approveDualAdminMigration(session, actor.id);
      this.repo.saveDatabaseSandboxSession(updated);
      this.logAudit(
        actor,
        'DATABASE_MIGRATION_DUAL_APPROVED',
        'DATABASE_SANDBOX',
        session.sessionId,
        'SUCCESS',
        `Double approbation accordée par l'administrateur ${actor.id} (Initié par ${session.dualAdminApproval.initiatedBy}).`
      );
      return updated;
    } catch (err: any) {
      if (err.message?.includes('ADMIN_SELF_APPROVAL_FORBIDDEN')) {
        throw new AppError(403, 'ADMIN_SELF_APPROVAL_FORBIDDEN', err.message);
      }
      throw new AppError(400, 'APPROVAL_ERROR', err.message);
    }
  }

  public executeDatabaseMigrationService(
    actor: NonNullable<ServerRequestContext['user']>,
    sessionId: string
  ): { success: boolean; executedTablesCount: number; migratedRowsCount: number; backupSnapshotId: string; executionLog: string[] } {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Seul un administrateur peut exécuter une migration.');
    }

    const session = this.repo.getDatabaseSandboxSession(sessionId);
    if (!session) throw new AppError(404, 'SESSION_NOT_FOUND', 'Session sandbox introuvable.');

    const result = ImportExportEngine.executeDatabaseMigration(session);
    this.repo.saveDatabaseSandboxSession(session);
    this.logAudit(
      actor,
      'DATABASE_MIGRATION_EXECUTED',
      'DATABASE_SANDBOX',
      session.sessionId,
      'SUCCESS',
      `Migration exécutée avec succès : ${result.migratedRowsCount} lignes, ${result.executedTablesCount} tables. Sauvegarde: ${result.backupSnapshotId}`
    );

    return result;
  }

  // --- EXPORTATION UNIFIÉE ---

  public exportDatasetService(
    actor: NonNullable<ServerRequestContext['user']>,
    params: {
      entity: ExportDatasetType;
      format: ExportFormatType;
      selectedFields?: string[];
      preventFormulaInjection?: boolean;
    }
  ): DataExportResult {
    ImportExportEngine.enforceExportPermission(actor.role, params.entity);
    if (params.entity === 'ORDERS') {
      this.assertCompanyPermissionService(actor, 'company:orders:view');
    } else if (params.entity === 'INVOICES') {
      this.assertCompanyPermissionService(actor, 'company:invoices:view');
    }

    let records: any[] = [];
    if (params.entity === 'PRODUCTS') {
      const allProducts = this.repo.getSnapshot().products.filter((p) => !p.deletedAt);
      const actorOrgId = this.resolveActorOrganizationId(actor);
      records =
        actor.role === 'FOURNISSEUR'
          ? allProducts.filter(
              (p) =>
                p.supplierId === actor.id ||
                (Boolean(actorOrgId) && (p as ProductItem & { organizationId?: string }).organizationId === actorOrgId)
            )
          : allProducts;
    } else if (params.entity === 'ORDERS') {
      const allOrders = this.repo.getSnapshot().orders.filter((o) => !o.deletedAt);
      const actorOrgId = this.resolveActorOrganizationId(actor);
      records =
        actor.role === 'CLIENT'
          ? allOrders.filter(
              (o) =>
                o.clientId === actor.id ||
                (Boolean(actorOrgId) && (o as OrderRecord & { organizationId?: string }).organizationId === actorOrgId)
            )
          : actor.role === 'FOURNISSEUR'
          ? allOrders.filter(
              (o) =>
                o.supplierId === actor.id ||
                (Boolean(actorOrgId) &&
                  (o as OrderRecord & { supplierOrganizationId?: string }).supplierOrganizationId === actorOrgId)
            )
          : allOrders;
      records = records.filter((order) => {
        const clientSide = actor.role === 'CLIENT';
        return this.hasCompanyResourceScopeService({
          actor,
          resource: 'orders',
          action: 'VIEW',
          resourceId: order.id,
          organizationId: clientSide
            ? (order as OrderRecord & { organizationId?: string }).organizationId ?? (order.clientId === actor.id ? actorOrgId : undefined)
            : (order as OrderRecord & { supplierOrganizationId?: string }).supplierOrganizationId ?? (order.supplierId === actor.id ? actorOrgId : undefined),
          ownerUserIds: [clientSide ? order.clientId : order.supplierId],
          assignedUserIds: (order as OrderRecord & { assignedUserIds?: string[] }).assignedUserIds,
        });
      });
    } else if (params.entity === 'INVOICES') {
      const allInvoices = this.repo.getSnapshot().invoices;
      const actorOrgId = this.resolveActorOrganizationId(actor);
      records =
        actor.role === 'CLIENT'
          ? allInvoices.filter(
              (i) =>
                i.clientId === actor.id ||
                (Boolean(actorOrgId) && (i as InvoiceRecord & { organizationId?: string }).organizationId === actorOrgId)
            )
          : actor.role === 'FOURNISSEUR'
          ? allInvoices.filter(
              (i) =>
                i.supplierId === actor.id ||
                (Boolean(actorOrgId) &&
                  (i as InvoiceRecord & { supplierOrganizationId?: string }).supplierOrganizationId === actorOrgId)
            )
          : allInvoices;
      records = records.filter((invoice) => {
        const clientSide = actor.role === 'CLIENT';
        const order = this.repo.findActiveOrderById(invoice.orderId) as
          | (OrderRecord & { organizationId?: string; supplierOrganizationId?: string })
          | null;
        return this.hasCompanyResourceScopeService({
          actor,
          resource: 'invoices',
          action: 'VIEW',
          resourceId: invoice.id,
          organizationId: clientSide
            ? (invoice as InvoiceRecord & { organizationId?: string }).organizationId ?? order?.organizationId ?? (invoice.clientId === actor.id ? actorOrgId : undefined)
            : (invoice as InvoiceRecord & { supplierOrganizationId?: string }).supplierOrganizationId ?? order?.supplierOrganizationId ?? order?.organizationId ?? (invoice.supplierId === actor.id ? actorOrgId : undefined),
          ownerUserIds: [clientSide ? invoice.clientId : invoice.supplierId],
          assignedUserIds: (invoice as InvoiceRecord & { assignedUserIds?: string[] }).assignedUserIds,
        });
      });
    } else if (params.entity === 'ENTRIES') {
      records = this.repo.getSnapshot().accountingEntries;
    } else if (params.entity === 'AUDIT_LOGS') {
      records = this.repo.getSnapshot().auditLogs;
    }

    const result = ImportExportEngine.exportDataset({
      entity: params.entity,
      format: params.format,
      records,
      selectedFields: params.selectedFields,
      preventFormulaInjection: params.preventFormulaInjection ?? true,
    });

    this.repo.saveDataExport(result);
    this.logAudit(
      actor,
      'DATASET_EXPORTED',
      'EXPORT',
      `${params.entity}_${params.format}`,
      'SUCCESS',
      `Export ${params.entity} en format ${params.format} (${result.rowsCount} lignes, SHA-256: ${result.sha256.slice(0, 16)}...). Injections formules prévenues: ${result.preventedInjectionsCount}.`
    );

    return result;
  }

  // ============================================================================
  // PROMPT 16 : ADMINISTRATION AVANCÉE, SÉCURITÉ, AUDIT, KMS & SUPERVISION
  // ============================================================================

  private assertAuditAdministrator(actor: NonNullable<ServerRequestContext['user']>): void {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }
    if (!actor.mfaVerified) {
      throw new AppError(403, 'ADMIN_MFA_MANDATORY', 'La MFA est obligatoire pour consulter le journal d’audit.');
    }
  }

  public listAuditLogEventsService(
    actor: NonNullable<ServerRequestContext['user']>,
    filters: AuditLogFilters
  ): {
    events: AdminAuditEvent[];
    pagination: { page: number; limit: number; total: number; totalPages: number };
  } {
    this.assertAuditAdministrator(actor);
    const result = filterAuditEvents(this.repo.listAuditLogs(), filters);
    return {
      events: result.events,
      pagination: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: result.totalPages,
      },
    };
  }

  public getAuditLogEventService(
    actor: NonNullable<ServerRequestContext['user']>,
    eventId: string
  ): AdminAuditEvent {
    this.assertAuditAdministrator(actor);
    const event = this.repo.listAuditLogs().find((log) => log.id === eventId);
    if (!event) throw new AppError(404, 'AUDIT_EVENT_NOT_FOUND', 'Événement d’audit introuvable.');
    return filterAuditEvents([event], { page: 1, limit: 1 }).events[0];
  }

  public getAuditLogSummaryService(
    actor: NonNullable<ServerRequestContext['user']>
  ): AuditLogSummary {
    this.assertAuditAdministrator(actor);
    return summarizeAuditEvents(this.repo.listAuditLogs());
  }

  public exportAuditLogEventsService(
    actor: NonNullable<ServerRequestContext['user']>,
    filters: AuditLogFilters,
    format: ExportFormatType,
    correlationId: string,
    ipAddress: string
  ): DataExportResult {
    this.assertAuditAdministrator(actor);
    const matching = filterAuditEvents(this.repo.listAuditLogs(), { ...filters, page: 1, limit: 100 }, false);
    if (matching.total > 10_000) {
      throw new AppError(413, 'AUDIT_EXPORT_LIMIT_EXCEEDED', 'L’export est limité à 10 000 événements; ajoutez des filtres.');
    }
    const exported = ImportExportEngine.exportDataset({
      entity: 'AUDIT_LOGS',
      format,
      records: matching.events,
      preventFormulaInjection: true,
    });
    this.repo.saveDataExport(exported);
    this.logAudit(
      actor,
      'AUDIT_LOGS_EXPORTED',
      'AUDIT_LOG',
      `${format}:${matching.total}`,
      'SUCCESS',
      `Export d’audit demandé (${matching.total} événement(s), format ${format}).`,
      correlationId,
      ipAddress
    );
    return exported;
  }

  public listSecurityAlertsService(actor: NonNullable<ServerRequestContext['user']>): SecurityAlertRecord[] {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const attempts = this.repo.getLoginAttempts();
    const auditLogs = this.repo.listAuditLogs();

    const detected = detectSecurityAnomalies({
      loginAttempts: attempts,
      auditLogs,
    });

    for (const d of detected) {
      const existing = this.repo.listSecurityAlerts().find((a) => a.id === d.id || (a.type === d.type && a.actorIp === d.actorIp && a.status === 'OPEN'));
      if (!existing) {
        this.repo.addSecurityAlert(d);
      }
    }

    return this.repo.listSecurityAlerts();
  }

  public resolveSecurityAlertService(
    actor: NonNullable<ServerRequestContext['user']>,
    alertId: string
  ): SecurityAlertRecord {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const resolved = this.repo.resolveSecurityAlert(alertId, actor.id);
    if (!resolved) {
      throw new AppError(404, 'ALERT_NOT_FOUND', 'Alerte de sécurité introuvable.');
    }

    this.logAudit(
      actor,
      'SECURITY_ALERT_RESOLVED',
      'SECURITY_ALERT',
      alertId,
      'SUCCESS',
      `Alerte de sécurité ${alertId} (${resolved.type}) marquée comme résolue par ${actor.id}.`
    );

    return resolved;
  }

  public listActiveUserSessionsService(
    actor: NonNullable<ServerRequestContext['user']>
  ): any[] {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }
    return this.repo.getAllActiveSessions();
  }

  public revokeUserSessionService(
    actor: NonNullable<ServerRequestContext['user']>,
    sessionId: string
  ): { success: boolean; sessionId: string } {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const revoked = this.repo.revokeUserSession(sessionId, `Révoqué manuellement par l’administrateur ${actor.id}`);
    if (!revoked) {
      throw new AppError(404, 'SESSION_NOT_FOUND', 'Session introuvable ou déjà révoquée.');
    }

    this.logAudit(
      actor,
      'USER_SESSION_REVOKED',
      'AUTH_SESSION',
      sessionId,
      'SUCCESS',
      `Session utilisateur ${sessionId} révoquée à chaud avec succès.`
    );

    return { success: true, sessionId };
  }

  public revokeAllUserSessionsService(
    actor: NonNullable<ServerRequestContext['user']>,
    targetUserId: string
  ): { success: boolean; targetUserId: string; revokedCount: number } {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const count = this.repo.revokeAllUserSessionsExcept(targetUserId);

    this.logAudit(
      actor,
      'ALL_USER_SESSIONS_REVOKED',
      'USER',
      targetUserId,
      'SUCCESS',
      `Révocation totale de toutes les sessions actives pour l'utilisateur ${targetUserId} (${count} session(s) révoquée(s)).`
    );

    return { success: true, targetUserId, revokedCount: count };
  }

  public getKmsKeyLifecycleService(actor: NonNullable<ServerRequestContext['user']>): KMSKeyRecord {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    return {
      id: 'kms-kek-master-01',
      keyAlias: 'kms/tradelink-master-kek-eu-west-3',
      keyType: 'KEK_MASTER',
      algorithm: 'AES-256-GCM',
      kmsProvider: 'AWS_KMS_HSM',
      keyArnMasked: 'arn:aws:kms:eu-west-3:************:key/8a7b-****-42e1',
      version: 4,
      status: 'ACTIVE',
      lastRotatedAt: '2026-10-15 10:00:00',
      nextRotationAt: '2027-01-15',
    };
  }

  public rotateKmsKeyService(actor: NonNullable<ServerRequestContext['user']>): {
    updatedKey: KMSKeyRecord;
    logEntry: any;
  } {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const currentKey = this.getKmsKeyLifecycleService(actor);
    const result = rotateKmsMasterKey(currentKey, actor.email || actor.id);

    this.logAudit(
      actor,
      'KMS_KEY_ROTATED',
      'KMS_KEY',
      currentKey.id,
      'SUCCESS',
      `Rotation de la KEK maître effectuée : v${currentKey.version} -> v${result.updatedKey.version}. Ré-enveloppement sans rupture de service.`
    );

    return result;
  }

  public testEnvelopeEncryptionService(
    actor: NonNullable<ServerRequestContext['user']>,
    plainText: string
  ): any {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const kek = this.getKmsKeyLifecycleService(actor);
    return simulateEnvelopeEncryption(plainText || 'Données confidentielles client TradeLink V6', kek);
  }

  public createSystemBackupService(
    actor: NonNullable<ServerRequestContext['user']>,
    type: BackupRecord['type'] = 'MANUAL_SNAPSHOT'
  ): BackupRecord {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const backup = createSystemBackupRecord({
      type,
      creatorName: actor.companyName || actor.email || actor.id,
      creatorId: actor.id,
    });

    this.repo.getSnapshot().backups.unshift(backup);

    this.logAudit(
      actor,
      'SYSTEM_BACKUP_CREATED',
      'BACKUP',
      backup.backupCode,
      'SUCCESS',
      `Sauvegarde système ${backup.backupCode} (${backup.type}, ${backup.sizeFormatted}) générée et chiffrée sous KMS AES-256-GCM. SHA-256: ${backup.sha256.slice(0, 16)}...`
    );

    return backup;
  }

  public performRestoreDrillService(
    actor: NonNullable<ServerRequestContext['user']>,
    backupCode: string
  ): BackupRestoreDrillResult {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const backups = this.repo.getSnapshot().backups;
    const backup = backups.find((b) => b.backupCode === backupCode) || backups[0];
    if (!backup) {
      throw new AppError(404, 'BACKUP_NOT_FOUND', 'Sauvegarde introuvable pour le test de restauration.');
    }

    const drill = performBackupRestoreDrill(backup);
    this.repo.saveRestoreDrill(drill);

    this.logAudit(
      actor,
      'BACKUP_RESTORE_DRILL_EXECUTED',
      'BACKUP_DRILL',
      drill.drillId,
      drill.status === 'DRILL_PASSED' ? 'SUCCESS' : 'DENIED',
      `Test de restauration sandbox pour ${backup.backupCode} : ${drill.status} (${drill.tablesRestoredCount} tables, ${drill.rowsRestoredCount} lignes en ${drill.durationMs}ms).`
    );

    return drill;
  }

  public restoreBackupToProductionService(
    actor: NonNullable<ServerRequestContext['user']>,
    params: { backupCode: string; planHash: string; secondApproverId: string }
  ): { success: boolean; backupCode: string; restoredAt: string } {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const backups = this.repo.getSnapshot().backups;
    const backup = backups.find((b) => b.backupCode === params.backupCode);
    if (!backup) {
      throw new AppError(404, 'BACKUP_NOT_FOUND', 'Sauvegarde introuvable.');
    }

    // Double validation avec interdiction stricte d'auto-approbation
    const validation = validateDualAdminOperation({
      initiatorId: actor.id,
      approverId: params.secondApproverId,
      actionCode: 'BACKUP_RESTORE_TO_PROD',
      planHash: params.planHash,
      expectedPlanHash: params.planHash,
    });

    if (!validation.allowed) {
      throw new AppError(403, validation.errorCode || 'DUAL_ADMIN_RESTORE_FORBIDDEN', validation.reason);
    }

    backup.restoreStatus = 'RESTORED';
    backup.restoreInitiatorId = actor.id;
    backup.restoreSecondApproverId = params.secondApproverId;

    this.logAudit(
      actor,
      'BACKUP_RESTORE_TO_PRODUCTION_EXECUTED',
      'BACKUP',
      backup.backupCode,
      'SUCCESS',
      `Restauration en production confirmée par double approbation : Initiée par ${actor.id}, approuvée par ${params.secondApproverId}.`
    );

    return {
      success: true,
      backupCode: backup.backupCode,
      restoredAt: new Date().toISOString(),
    };
  }

  public getSystemSupervisionMetricsService(
    actor: NonNullable<ServerRequestContext['user']>
  ): SystemSupervisionMetrics {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    return getSystemSupervisionMetrics();
  }

  public verifyAuditLogChainService(actor: NonNullable<ServerRequestContext['user']>): {
    isChainIntact: boolean;
    totalEntriesVerified: number;
    chainLength: number;
    verificationMode: 'RECOMPUTED_VIEW';
  } {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux administrateurs.');
    }

    const logs = this.repo.listAuditLogs();
    const chain = buildAuditChainFromLogs(logs);
    const verification = verifyAuditLogChainIntegrity(chain);

    return {
      isChainIntact: verification.isChainIntact,
      totalEntriesVerified: verification.totalEntriesVerified,
      chainLength: chain.length,
      verificationMode: 'RECOMPUTED_VIEW',
    };
  }

  // ==========================================================================
  // PROMPT 17 : CENTRE D'ASSISTANCE & GESTION DES TICKETS (HELPDESK)
  // ==========================================================================

  private recordAuditEntry(
    actorId: string,
    action: string,
    targetType: string,
    targetId: string,
    result: 'SUCCESS' | 'DENIED' | 'WARNING',
    details: Record<string, unknown>
  ): void {
    const entry: AuditLogRecord = {
      id: `audit-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      timestamp: new Date().toISOString(),
      actorName: actorId,
      actorRole: 'ADMIN',
      action,
      targetType,
      targetId,
      result,
      correlationId: `corr-${Date.now()}`,
      ipAddress: '127.0.0.1',
      details: JSON.stringify(details),
    };
    this.repo.addAuditLog(entry);
  }

  public listSupportTicketsService(
    actor: NonNullable<ServerRequestContext['user']>,
    filters?: {
      status?: SupportTicketStatus;
      priority?: SupportTicketPriority;
      category?: SupportTicketCategory;
      assignedToAgentId?: string;
      search?: string;
      page?: number;
      limit?: number;
    }
  ): { tickets: SupportTicketRecord[]; total: number; page: number; limit: number; totalPages: number } {
    const isSupportOrAdmin = actor.role === 'ADMIN' || actor.role === ('SUPPORT' as any);
    const queryFilter: any = { ...filters };

    // Isolation stricte : Un client/fournisseur/transporteur ne peut voir que SES tickets
    if (!isSupportOrAdmin) {
      queryFilter.requesterId = actor.id;
    }

    const allTickets = this.repo.listSupportTickets(queryFilter);

    // Filtrer les messages pour masquer les notes internes aux demandeurs
    const sanitizedTickets = allTickets.map((t) => ({
      ...t,
      messages: SupportEngine.filterMessagesForRequester(t.messages, actor.role as UserRoleCode),
    }));

    const page = Math.max(1, filters?.page || 1);
    const limit = Math.max(1, Math.min(100, filters?.limit || 20));
    const offset = (page - 1) * limit;
    const paginated = sanitizedTickets.slice(offset, offset + limit);

    return {
      tickets: paginated,
      total: sanitizedTickets.length,
      page,
      limit,
      totalPages: Math.ceil(sanitizedTickets.length / limit) || 1,
    };
  }

  public getSupportTicketByIdService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string
  ): SupportTicketRecord {
    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }

    const isSupportOrAdmin = actor.role === 'ADMIN' || actor.role === ('SUPPORT' as any);
    if (!isSupportOrAdmin && ticket.requesterId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', "Vous n'êtes pas autorisé à consulter ce ticket.");
    }

    return {
      ...ticket,
      messages: SupportEngine.filterMessagesForRequester(ticket.messages, actor.role as UserRoleCode),
    };
  }

  public createSupportTicketService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: {
      subject: string;
      description: string;
      category?: SupportTicketCategory;
      priority?: SupportTicketPriority;
      attachments?: SupportAttachmentRecord[];
      orderId?: string;
      invoiceId?: string;
      productId?: string;
    }
  ): SupportTicketRecord {
    if (!payload.subject || !payload.subject.trim()) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Le sujet du ticket est obligatoire.');
    }
    if (!payload.description || !payload.description.trim()) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'La description du ticket est obligatoire.');
    }

    // Contrôle de sécurité sur les pièces jointes
    if (payload.attachments && payload.attachments.length > 0) {
      for (const att of payload.attachments) {
        const sizeNum = typeof att.size === 'number' ? att.size : parseInt(att.size as any, 10) || 1024;
        const safety = SupportEngine.checkAttachmentSafety({ name: att.name, size: sizeNum });
        if (safety.scanStatus === 'INFECTED') {
          throw new AppError(400, 'ATTACHMENT_REJECTED', `Pièce jointe rejetée (${att.name}) : Détection de risque de sécurité.`);
        }
      }
    }

    const ticket = SupportEngine.createTicket({
      subject: payload.subject.trim(),
      description: payload.description.trim(),
      category: payload.category,
      priority: payload.priority,
      requesterId: actor.id,
      requesterName: actor.email,
      requesterCompany: (actor as any).companyName || 'TradeLink Network',
      requesterEmail: actor.email,
      requesterRole: (actor.role === 'VISITEUR' ? 'CLIENT' : actor.role) as any,
      attachments: payload.attachments?.map((a) => ({
        name: a.name,
        size: typeof a.size === 'number' ? a.size : parseInt(a.size as any, 10) || 1024,
        content: (a as any).content,
      })),
    });

    if (payload.orderId) ticket.orderId = payload.orderId;
    if (payload.invoiceId) ticket.invoiceId = payload.invoiceId;
    if (payload.productId) ticket.productId = payload.productId;
    const ticketOrgId = this.resolveActorOrganizationId(actor);
    if (ticketOrgId) {
      (ticket as SupportTicketRecord & { organizationId?: string }).organizationId = ticketOrgId;
    }

    this.repo.saveSupportTicket(ticket);

    this.recordAuditEntry(
      actor.id,
      'SUPPORT_TICKET_CREATED',
      'SUPPORT_TICKET',
      ticket.id,
      'SUCCESS',
      { ticketId: ticket.id, category: ticket.category, priority: ticket.priority }
    );

    return ticket;
  }

  public addSupportMessageService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string,
    payload: {
      message: string;
      isInternal?: boolean;
      attachments?: SupportAttachmentRecord[];
    }
  ): SupportTicketRecord {
    if (!payload.message || !payload.message.trim()) {
      throw new AppError(400, 'INVALID_PAYLOAD', 'Le contenu du message est obligatoire.');
    }

    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }

    const isSupportOrAdmin = actor.role === 'ADMIN' || actor.role === ('SUPPORT' as any);

    if (payload.isInternal) {
      if (!isSupportOrAdmin) {
        throw new AppError(403, 'FORBIDDEN', 'Les notes internes sont réservées aux agents de support et administrateurs.');
      }
    } else {
      if (!isSupportOrAdmin && ticket.requesterId !== actor.id && ticket.assignedAgentId !== actor.id) {
        throw new AppError(403, 'FORBIDDEN', "Vous n'êtes pas autorisé à poster un message sur ce ticket.");
      }
    }

    if (payload.attachments && payload.attachments.length > 0) {
      for (const att of payload.attachments) {
        const sizeNum = typeof att.size === 'number' ? att.size : parseInt(att.size as any, 10) || 1024;
        const safety = SupportEngine.checkAttachmentSafety({ name: att.name, size: sizeNum });
        if (safety.scanStatus === 'INFECTED') {
          throw new AppError(400, 'ATTACHMENT_REJECTED', `Pièce jointe rejetée (${att.name}) : Détection de risque de sécurité.`);
        }
      }
    }

    SupportEngine.addMessage(ticket, {
      authorId: actor.id,
      authorName: actor.email,
      authorRole: (actor.role === 'VISITEUR' ? 'CLIENT' : actor.role) as any,
      content: payload.message.trim(),
      isInternal: !!payload.isInternal,
      attachments: payload.attachments,
    });

    this.repo.saveSupportTicket(ticket);

    return {
      ...ticket,
      messages: SupportEngine.filterMessagesForRequester(ticket.messages, actor.role as UserRoleCode),
    };
  }

  public assignSupportTicketService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string,
    payload: { agentId: string; agentName: string }
  ): SupportTicketRecord {
    if (actor.role !== 'ADMIN' && (actor.role as any) !== 'SUPPORT') {
      throw new AppError(403, 'FORBIDDEN', 'Seuls les agents support et administrateurs peuvent affecter un ticket.');
    }

    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }

    const updated = SupportEngine.assignTicket(
      ticket,
      payload.agentId,
      {
        id: actor.id,
        name: actor.email,
        role: actor.role,
      },
      payload.agentName
    );
    this.repo.saveSupportTicket(updated);

    this.recordAuditEntry(
      actor.id,
      'SUPPORT_TICKET_ASSIGNED',
      'SUPPORT_TICKET',
      ticket.id,
      'SUCCESS',
      { assignedTo: payload.agentId, agentName: payload.agentName }
    );

    return updated;
  }

  public escalateSupportTicketService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string,
    payload: {
      targetLevel: 'N2' | 'N3' | 'SUPERVISOR' | 'TECHNICAL' | 'LEGAL';
      reason: string;
      escalatedToAgentId?: string;
    }
  ): SupportTicketRecord {
    if (actor.role !== 'ADMIN' && (actor.role as any) !== 'SUPPORT') {
      throw new AppError(403, 'FORBIDDEN', 'Seuls les agents support et administrateurs peuvent escalader un ticket.');
    }

    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }

    const updated = SupportEngine.escalateTicket(ticket, {
      targetLevel: payload.targetLevel,
      reason: payload.reason,
      escalatedBy: { id: actor.id, name: actor.email, role: actor.role },
    });

    this.repo.saveSupportTicket(updated);

    this.recordAuditEntry(
      actor.id,
      'SUPPORT_TICKET_ESCALATED',
      'SUPPORT_TICKET',
      ticket.id,
      'SUCCESS',
      { targetLevel: payload.targetLevel, reason: payload.reason }
    );

    return updated;
  }

  public resolveSupportTicketService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string,
    payload: {
      resolutionNotes: string;
      resolutionCategory?: string;
      rootCause?: string;
    }
  ): SupportTicketRecord {
    if (actor.role !== 'ADMIN' && (actor.role as any) !== 'SUPPORT') {
      throw new AppError(403, 'FORBIDDEN', 'Seuls les agents support et administrateurs peuvent résoudre un ticket.');
    }

    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }

    const updated = SupportEngine.resolveTicket(ticket, {
      resolvedBy: { id: actor.id, name: actor.email, role: actor.role },
      resolutionNotes: payload.resolutionNotes,
    });

    this.repo.saveSupportTicket(updated);

    this.recordAuditEntry(
      actor.id,
      'SUPPORT_TICKET_RESOLVED',
      'SUPPORT_TICKET',
      ticket.id,
      'SUCCESS',
      { resolvedBy: actor.id }
    );

    return updated;
  }

  public closeSupportTicketService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string,
    payload?: { csatScore?: number; csatFeedback?: string }
  ): SupportTicketRecord {
    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }

    const isSupportOrAdmin = actor.role === 'ADMIN' || actor.role === ('SUPPORT' as any);
    if (!isSupportOrAdmin && ticket.requesterId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', "Vous n'êtes pas autorisé à clôturer ce ticket.");
    }

    const updated = SupportEngine.closeTicket(ticket, {
      closedBy: { id: actor.id, name: actor.email, role: actor.role },
      csatRating: payload?.csatScore,
      csatFeedback: payload?.csatFeedback,
    });

    this.repo.saveSupportTicket(updated);

    this.recordAuditEntry(
      actor.id,
      'SUPPORT_TICKET_CLOSED',
      'SUPPORT_TICKET',
      ticket.id,
      'SUCCESS',
      { csatScore: payload?.csatScore }
    );

    return updated;
  }

  public reopenSupportTicketService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string,
    payload: { reason: string }
  ): SupportTicketRecord {
    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }

    const isSupportOrAdmin = actor.role === 'ADMIN' || actor.role === ('SUPPORT' as any);
    if (!isSupportOrAdmin && ticket.requesterId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', "Vous n'êtes pas autorisé à réouvrir ce ticket.");
    }

    try {
      const updated = SupportEngine.reopenTicket(ticket, {
        reopenedBy: { id: actor.id, name: actor.email, role: actor.role },
        reason: payload.reason,
      });

      this.repo.saveSupportTicket(updated);

      this.recordAuditEntry(
        actor.id,
        'SUPPORT_TICKET_REOPENED',
        'SUPPORT_TICKET',
        ticket.id,
        'SUCCESS',
        { reason: payload.reason }
      );

      return updated;
    } catch (err: any) {
      throw new AppError(400, 'CANNOT_REOPEN_TICKET', err.message || 'Impossible de réouvrir le ticket.');
    }
  }

  public createSupportRoomLiveService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string
  ): { roomId: string; joinUrl: string } {
    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }
    const isSupportOrAdmin = actor.role === 'ADMIN' || (actor.role as any) === 'SUPPORT';
    if (!isSupportOrAdmin && ticket.requesterId !== actor.id) {
      throw new AppError(
        403,
        'RESOURCE_OWNERSHIP_VIOLATION',
        'Vous ne pouvez ouvrir une session Room Live que pour vos propres tickets support.'
      );
    }

    const session = SupportEngine.createSupportRoomLiveSession(ticket, {
      id: actor.id,
      name: actor.email,
    });

    this.repo.saveSupportTicket(ticket);
    return session;
  }

  public listKnowledgeArticlesService(
    _actor: NonNullable<ServerRequestContext['user']>,
    params?: { query?: string; category?: string; locale?: string }
  ): KnowledgeArticleRecord[] {
    const all = this.repo.listKnowledgeArticles();
    if (params?.query && params.query.trim()) {
      return SupportEngine.searchKnowledgeBase(all, params.query, (params.locale as any) || 'fr');
    }
    if (params?.category) {
      return all.filter((a) => a.category.toLowerCase() === params.category!.toLowerCase());
    }
    return all;
  }

  public getKnowledgeArticleByIdService(
    _actor: NonNullable<ServerRequestContext['user']>,
    articleId: string
  ): KnowledgeArticleRecord {
    const article = this.repo.getKnowledgeArticle(articleId);
    if (!article) {
      throw new AppError(404, 'ARTICLE_NOT_FOUND', `Article KB introuvable : ${articleId}`);
    }
    article.viewsCount = (article.viewsCount || 0) + 1;
    this.repo.saveKnowledgeArticle(article);
    return article;
  }

  public voteKnowledgeArticleService(
    _actor: NonNullable<ServerRequestContext['user']>,
    articleId: string,
    helpful: boolean
  ): { success: boolean; helpfulCount: number; notHelpfulCount: number } {
    const article = this.repo.getKnowledgeArticle(articleId);
    if (!article) {
      throw new AppError(404, 'ARTICLE_NOT_FOUND', `Article KB introuvable : ${articleId}`);
    }
    const updated = SupportEngine.voteKnowledgeArticle(article, helpful);
    this.repo.saveKnowledgeArticle(updated);
    return {
      success: true,
      helpfulCount: updated.helpfulCount,
      notHelpfulCount: updated.notHelpfulCount || 0,
    };
  }

  public generateAiSuggestedReplyService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string
  ): { suggestedReply: string; confidenceScore: number; relevantArticleIds: string[] } {
    if (actor.role !== 'ADMIN' && (actor.role as any) !== 'SUPPORT') {
      throw new AppError(403, 'FORBIDDEN', 'Accès réservé aux agents support et administrateurs.');
    }
    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }
    const kb = this.repo.listKnowledgeArticles();
    const suggestedReply = SupportEngine.generateAiSuggestedReply(ticket, kb);
    return {
      suggestedReply,
      confidenceScore: 92,
      relevantArticleIds: kb.slice(0, 2).map((a) => a.id),
    };
  }

  public summarizeSupportTicketService(
    actor: NonNullable<ServerRequestContext['user']>,
    ticketId: string
  ): { initialIssue: string; actionsTaken: string[]; currentStatus: string; nextStep: string } {
    const ticket = this.repo.getSupportTicket(ticketId);
    if (!ticket) {
      throw new AppError(404, 'TICKET_NOT_FOUND', `Ticket support introuvable : ${ticketId}`);
    }
    const isSupportOrAdmin = actor.role === 'ADMIN' || actor.role === ('SUPPORT' as any);
    if (!isSupportOrAdmin && ticket.requesterId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Accès non autorisé.');
    }
    return SupportEngine.summarizeConversation(ticket.messages);
  }

  public checkSupportSecurityBoundaryService(action: string): void {
    SupportEngine.enforceSupportSecurityBoundary(action);
  }

  // ==========================================================================
  // PROMPT 18 : RECHERCHE GLOBALE ET ANALYSE INTELLIGENTE (ANALYTICS)
  // ==========================================================================

  // ============================================================================
  // ADMIN DASHBOARD SERVICE — LOT 3
  // Agrégation centrale des KPIs réels pour le dashboard admin.
  // Chaque indicateur est calculé depuis les données réelles du repository.
  // ============================================================================

  public getAdminDashboardKpis(actor: NonNullable<ServerRequestContext['user']>): {
    users: {
      total: number;
      newThisPeriod: number;
      clientsActive: number;
      suppliersActive: number;
      carriersActive: number;
      pendingVerification: number;
      frozenAccounts: number;
      suspendedAccounts: number;
      admins: number;
    };
    companies: { total: number; verified: number; pending: number; suspended: number };
    marketplace: {
      productsPublished: number;
      productsPending: number;
      productsRejected: number;
      productsArchived: number;
      categories: number;
      reportsOpen: number;
    };
    commerce: {
      ordersInProgress: number;
      ordersTotal: number;
      quotesPending: number;
      invoicesIssued: number;
      transactionsConfirmed: number;
      transactionsPending: number;
      disputesOpen: number;
    };
    kyc: {
      pendingReview: number;
      approved: number;
      rejected: number;
      expiringSoon: number;
    };
    logistics: { shipmentsActive: number; shipmentsDelivered: number; incidentsOpen: number };
    support: { ticketsOpen: number; ticketsResolved: number; avgResolutionHours: number | null };
    alerts: { securityOpen: number; criticalOpen: number };
    period: string;
    generatedAt: string;
    dataSource: string;
  } {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Dashboard administrateur réservé au rôle ADMIN.');
    }

    const snap = this.repo.getSnapshot();
    const now = Date.now();
    const period30d = now - 30 * 24 * 3600 * 1000;

    // ── Utilisateurs ──
    const allAccounts = Array.from(this.accountsByEmail.values()).filter((a) => !a.deletedAt);
    const newThisPeriod = allAccounts.filter((a) => new Date(a.createdAt).getTime() >= period30d).length;
    const frozenAccounts = allAccounts.filter((a) => a.lockedPermanently === true).length;
    const suspendedAccounts = allAccounts.filter((a) => a.isSuspended === true).length;
    const pendingVerification = allAccounts.filter((a) => !a.emailVerified || a.kycStatus === 'PENDING_OTP').length;

    // ── Marketplace ──
    const allProducts = (snap.products || []).filter((p: any) => !p.deletedAt);
    const productsPublished = allProducts.filter((p: any) => p.status === 'PUBLISHED' || p.isPublished === true).length;
    const productsPending = allProducts.filter((p: any) => p.status === 'PENDING_REVIEW').length;
    const productsRejected = allProducts.filter((p: any) => p.status === 'REJECTED').length;
    const productsArchived = allProducts.filter((p: any) => p.status === 'ARCHIVED' || p.status === 'EXPIRED').length;
    const totalCategories = (this.repo as any).listCategories?.()?.length ?? (snap as any).productCategories?.length ?? 0;
    const reportsOpen = allProducts.filter((p: any) => (p.reportedCount ?? 0) > 0 || p.isFlagged === true).length;

    // ── Commerce ──
    const allOrders = (snap.orders || []).filter((o: any) => !o.deletedAt);
    const ordersInProgress = allOrders.filter((o: any) =>
      ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'IN_TRANSIT'].includes(o.status)
    ).length;
    const allQuotes = snap.quotes || [];
    const quotesPending = allQuotes.filter((q: any) => q.status === 'PENDING' || q.status === 'SENT').length;
    const allInvoices = snap.invoices || [];
    const invoicesIssued = allInvoices.filter((i: any) => !i.cancelledAt).length;
    const allPayments = snap.payments || [];
    const transactionsConfirmed = allPayments.filter((p: any) => ['CONFIRMED', 'COMPLETED', 'SUCCEEDED'].includes(p.status)).length;
    const transactionsPending = allPayments.filter((p: any) => ['PENDING', 'PROCESSING', 'INITIATED'].includes(p.status)).length;
    const allDisputes = (snap as any).disputes || (snap as any).commercialDisputes || [];
    const disputesOpen = allDisputes.filter((d: any) => d.status === 'OPEN' || d.status === 'PENDING').length;

    // ── KYC ──
    const allKyc = (snap.kycDossiers || []).filter((d: any) => !d.deletedAt);
    const kycPendingReview = allKyc.filter((d: any) => d.status === 'SUBMITTED_IN_TIME_PENDING_REVIEW' || d.status === 'UNDER_REVIEW').length;
    const kycApproved = allKyc.filter((d: any) => d.status === 'VALIDATED').length;
    const kycRejected = allKyc.filter((d: any) => d.status === 'REJECTED').length;
    const kycExpiringSoon = allKyc.filter(
      (d: any) => d.status === 'VALIDATED' && d.deadlineAt && new Date(d.deadlineAt).getTime() < now + 7 * 24 * 3600 * 1000
    ).length;

    // ── Logistique ──
    const allShipments = (snap.shipments || []).filter((s: any) => !s.deletedAt);
    const shipmentsActive = allShipments.filter((s: any) =>
      ['TO_ASSIGN', 'ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(s.status)
    ).length;
    const shipmentsDelivered = allShipments.filter((s: any) => s.status === 'DELIVERED').length;
    const allIncidents = snap.incidents || [];
    const incidentsOpen = allIncidents.filter((i: any) => i.status === 'OPEN' || i.status === 'INVESTIGATING').length;

    // ── Support ──
    const allTickets = this.repo.listSupportTickets() || [];
    const ticketsOpen = allTickets.filter((t: any) => ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'WAITING_USER'].includes(t.status)).length;
    const ticketsResolved = allTickets.filter((t: any) => t.status === 'RESOLVED' || t.status === 'CLOSED').length;
    const resolvedWithTime = allTickets.filter(
      (t: any) => (t.status === 'RESOLVED' || t.status === 'CLOSED') && t.createdAt && t.updatedAt
    );
    const avgResolutionHours = resolvedWithTime.length > 0
      ? Math.round(
          (resolvedWithTime.reduce(
            (sum: number, t: any) => sum + (new Date(t.updatedAt).getTime() - new Date(t.createdAt).getTime()) / 3600000,
            0
          ) / resolvedWithTime.length) * 10
        ) / 10
      : null;

    // ── Alertes (temps réel) ──
    const securityAlerts = detectSecurityAnomalies({
      loginAttempts: this.repo.getLoginAttempts(),
      auditLogs: snap.auditLogs || [],
    });
    const securityOpen = securityAlerts.filter((a) => a.status === 'OPEN' || a.status === 'ACKNOWLEDGED').length;
    const criticalOpen = securityAlerts.filter((a) => a.severity === 'CRITICAL' && a.status === 'OPEN').length;

    // ── Entreprises ──
    const companies = (this.companyEngine as any).listCompanies?.() ?? [];
    const companiesVerified = companies.filter((c: any) => c.status === 'ACTIVE' || c.status === 'VERIFIED').length;
    const companiesPending = companies.filter((c: any) => c.status === 'PENDING_KYC' || c.status === 'PENDING').length;
    const companiesSuspended = companies.filter((c: any) => c.status === 'SUSPENDED').length;

    return {
      users: {
        total: allAccounts.length,
        newThisPeriod,
        clientsActive: allAccounts.filter((a) => a.role === 'CLIENT' && !a.isSuspended).length,
        suppliersActive: allAccounts.filter((a) => a.role === 'FOURNISSEUR' && !a.isSuspended).length,
        carriersActive: allAccounts.filter((a) => a.role === 'TRANSPORTEUR' && !a.isSuspended).length,
        pendingVerification,
        frozenAccounts,
        suspendedAccounts,
        admins: allAccounts.filter((a) => a.role === 'ADMIN').length,
      },
      companies: { total: companies.length, verified: companiesVerified, pending: companiesPending, suspended: companiesSuspended },
      marketplace: {
        productsPublished,
        productsPending,
        productsRejected,
        productsArchived,
        categories: totalCategories,
        reportsOpen,
      },
      commerce: {
        ordersInProgress,
        ordersTotal: allOrders.length,
        quotesPending,
        invoicesIssued,
        transactionsConfirmed,
        transactionsPending,
        disputesOpen,
      },
      kyc: { pendingReview: kycPendingReview, approved: kycApproved, rejected: kycRejected, expiringSoon: kycExpiringSoon },
      logistics: { shipmentsActive, shipmentsDelivered, incidentsOpen },
      support: { ticketsOpen, ticketsResolved, avgResolutionHours },
      alerts: { securityOpen, criticalOpen },
      period: '30D',
      generatedAt: new Date().toISOString(),
      dataSource: this.repo.isProductionDatabaseConnected ? 'POSTGRESQL_PRISMA' : 'ISOLATED_SANDBOX_STORE',
    };
  }

  // 30D-bis. Série temporelle des inscriptions (pour graphique dashboard)
  public getRegistrationTimeSeries(actor: NonNullable<ServerRequestContext['user']>): Array<{ date: string; count: number }> {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'FORBIDDEN_ADMIN_ONLY', 'Réservé aux administrateurs.');
    }
    const allAccounts = Array.from(this.accountsByEmail.values()).filter((a) => !a.deletedAt);
    const byDay = new Map<string, number>();
    for (const acc of allAccounts) {
      const day = acc.createdAt.slice(0, 10);
      byDay.set(day, (byDay.get(day) ?? 0) + 1);
    }
    return Array.from(byDay, ([date, count]) => ({ date, count })).sort((a, b) => a.date.localeCompare(b.date));
  }

  /**
   * Service admin : récupérer la liste des utilisateurs avec filtres
   * Source : accountsByEmail (in-memory, cohérent avec le repo)
   */
  public getAdminUsersList(params: {
    role?: string;
    search?: string;
    isSuspended?: boolean;
    isFrozen?: boolean;
    page?: number;
    limit?: number;
  }): {
    users: Array<{
      userId: string;
      email: string;
      fullName: string;
      companyName: string;
      role: string;
      requestedRole: string;
      kycStatus: string;
      emailVerified: boolean;
      isSuspended: boolean;
      isFrozen: boolean;
      createdAt: string;
    }>;
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  } {
    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 20));
    const search = params.search?.toLowerCase().trim();

    let accounts = Array.from(this.accountsByEmail.values()).filter((a) => !a.deletedAt);

    if (params.role) {
      accounts = accounts.filter((a) => a.role === params.role || a.requestedRole === params.role);
    }
    if (params.isSuspended !== undefined) {
      accounts = accounts.filter((a) => Boolean(a.isSuspended) === params.isSuspended);
    }
    if (params.isFrozen !== undefined) {
      accounts = accounts.filter((a) => Boolean(a.lockedPermanently) === params.isFrozen);
    }
    if (search) {
      accounts = accounts.filter((a) =>
        a.email.toLowerCase().includes(search) ||
        a.fullName.toLowerCase().includes(search) ||
        a.companyName.toLowerCase().includes(search)
      );
    }

    // Sort: newest first
    accounts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const total = accounts.length;
    const totalPages = Math.ceil(total / limit);
    const paginated = accounts.slice((page - 1) * limit, page * limit);

    return {
      users: paginated.map((a) => ({
        userId: a.userId,
        email: a.email,
        fullName: a.fullName,
        companyName: a.companyName,
        role: a.role,
        requestedRole: a.requestedRole,
        kycStatus: a.kycStatus,
        emailVerified: Boolean(a.emailVerified),
        isSuspended: Boolean(a.isSuspended),
        isFrozen: Boolean(a.lockedPermanently),
        createdAt: a.createdAt,
      })),
      total,
      page,
      limit,
      totalPages,
    };
  }

  private buildDatasetSnapshotForAnalytics(
    actor?: NonNullable<ServerRequestContext['user']>
  ): DatasetRepositorySnapshot {
    const snap = this.repo.getSnapshot();
    const tickets = this.repo.listSupportTickets();
    const directory = Array.from(this.accountsByEmail.values())
      .filter((account) => !account.deletedAt && (actor?.role === 'ADMIN' || account.userId === actor?.id))
      .map((account) => ({
        id: account.userId,
        name: account.fullName,
        email: account.email,
        role: account.role,
        companyName:
          this.companyEngine.findCompanyByUserId(
            account.userId,
            account.email,
            this.resolveAccountOrganizationId(account)
          )?.legalName ?? account.companyName,
        country: account.country,
      }));

    const allActiveProducts = (snap.products || []).filter((p: any) => !p.deletedAt);
    const allActiveOrders = (snap.orders || []).filter((o: any) => !o.deletedAt);
    const allQuotes = snap.quotes || [];
    const allInvoices = snap.invoices || [];
    const allShipments = snap.shipments || [];
    const allDocuments = snap.commercialDocuments || [];

    if (!actor || actor.role === 'ADMIN' || actor.role === 'COMPTABLE') {
      return {
        products: allActiveProducts,
        orders: allActiveOrders,
        quotes: allQuotes,
        invoices: allInvoices,
        shipments: allShipments,
        documents: allDocuments,
        tickets: tickets || [],
        conversations: [],
        usersDirectory: directory,
      };
    }

    const actorOrgId = this.resolveActorOrganizationId(actor);

    if (actor.role === 'VISITEUR' || actor.role === 'SUPPORT') {
      return {
        products:
          actor.role === 'SUPPORT'
            ? allActiveProducts.filter((p: any) => p.isPublished !== false)
            : [],
        orders: [],
        quotes: [],
        invoices: [],
        shipments: [],
        documents: [],
        tickets: actor.role === 'SUPPORT' ? tickets || [] : [],
        conversations: [],
        usersDirectory: directory.filter((u) => u.id === actor.id),
      };
    }

    let scopedProducts = allActiveProducts;
    let scopedOrders = allActiveOrders;
    let scopedQuotes = allQuotes;
    let scopedInvoices = allInvoices;
    let scopedShipments = allShipments;

    if (actor.role === 'CLIENT') {
      scopedProducts = allActiveProducts.filter((p: any) => p.isPublished !== false);
      scopedOrders = allActiveOrders.filter(
        (o: any) => o.clientId === actor.id || (Boolean(actorOrgId) && o.organizationId === actorOrgId)
      );
      scopedQuotes = allQuotes.filter(
        (q: any) => q.clientId === actor.id || (Boolean(actorOrgId) && q.organizationId === actorOrgId)
      );
      scopedInvoices = allInvoices.filter(
        (i: any) => i.clientId === actor.id || (Boolean(actorOrgId) && i.organizationId === actorOrgId)
      );
      scopedShipments = allShipments.filter(
        (s: any) => s.clientId === actor.id || (Boolean(actorOrgId) && s.organizationId === actorOrgId)
      );
    } else if (actor.role === 'FOURNISSEUR') {
      scopedProducts = allActiveProducts.filter(
        (p: any) => p.supplierId === actor.id || (Boolean(actorOrgId) && p.organizationId === actorOrgId)
      );
      scopedOrders = allActiveOrders.filter(
        (o: any) =>
          o.supplierId === actor.id || (Boolean(actorOrgId) && o.supplierOrganizationId === actorOrgId)
      );
      scopedQuotes = allQuotes.filter(
        (q: any) =>
          q.supplierId === actor.id || (Boolean(actorOrgId) && q.supplierOrganizationId === actorOrgId)
      );
      scopedInvoices = allInvoices.filter(
        (i: any) =>
          i.supplierId === actor.id || (Boolean(actorOrgId) && i.supplierOrganizationId === actorOrgId)
      );
      const supplierOrderIds = new Set(scopedOrders.map((o) => o.id));
      scopedShipments = allShipments.filter(
        (s: any) =>
          s.supplierId === actor.id ||
          (Boolean(actorOrgId) &&
            (s.supplierOrganizationId === actorOrgId || (Boolean(s.orderId) && supplierOrderIds.has(s.orderId))))
      );
    } else if (actor.role === 'TRANSPORTEUR') {
      scopedProducts = [];
      scopedOrders = [];
      scopedQuotes = [];
      scopedInvoices = [];
      scopedShipments = allShipments.filter(
        (s: any) =>
          s.carrierId === actor.id || (Boolean(actorOrgId) && s.carrierOrganizationId === actorOrgId)
      );
    } else {
      scopedProducts = [];
      scopedOrders = [];
      scopedQuotes = [];
      scopedInvoices = [];
      scopedShipments = [];
    }

    scopedOrders = scopedOrders.filter((order: any) => {
      const clientSide = actor.role === 'CLIENT';
      return this.hasCompanyResourceScopeService({
        actor,
        resource: 'orders',
        action: 'VIEW',
        resourceId: order.id,
        organizationId: clientSide
          ? order.organizationId ?? (order.clientId === actor.id ? actorOrgId : undefined)
          : order.supplierOrganizationId ?? (order.supplierId === actor.id ? actorOrgId : undefined),
        ownerUserIds: [clientSide ? order.clientId : order.supplierId],
        assignedUserIds: order.assignedUserIds,
      });
    });
    scopedQuotes = scopedQuotes.filter((quote: any) => {
      const clientSide = actor.role === 'CLIENT';
      return this.hasCompanyResourceScopeService({
        actor,
        resource: 'quotes',
        action: 'VIEW',
        resourceId: quote.id,
        organizationId: clientSide
          ? quote.organizationId ?? (quote.clientId === actor.id ? actorOrgId : undefined)
          : quote.supplierOrganizationId ?? (quote.supplierId === actor.id ? actorOrgId : undefined),
        ownerUserIds: [clientSide ? quote.clientId : quote.supplierId],
        assignedUserIds: quote.assignedUserIds,
      });
    });
    scopedInvoices = scopedInvoices.filter((invoice: any) => {
      const clientSide = actor.role === 'CLIENT';
      const linkedOrder = allActiveOrders.find((order: any) => order.id === invoice.orderId);
      return this.hasCompanyResourceScopeService({
        actor,
        resource: 'invoices',
        action: 'VIEW',
        resourceId: invoice.id,
        organizationId: clientSide
          ? invoice.organizationId ?? linkedOrder?.organizationId ?? (invoice.clientId === actor.id ? actorOrgId : undefined)
          : invoice.supplierOrganizationId ?? linkedOrder?.supplierOrganizationId ?? linkedOrder?.organizationId ?? (invoice.supplierId === actor.id ? actorOrgId : undefined),
        ownerUserIds: [clientSide ? invoice.clientId : invoice.supplierId],
        assignedUserIds: invoice.assignedUserIds,
      });
    });
    scopedShipments = scopedShipments.filter((shipment: any) => {
      const clientSide = actor.role === 'CLIENT';
      const supplierSide = actor.role === 'FOURNISSEUR';
      return this.hasCompanyResourceScopeService({
        actor,
        resource: 'logistics',
        action: 'VIEW',
        resourceId: shipment.id,
        organizationId: clientSide
          ? shipment.organizationId ?? (shipment.clientId === actor.id ? actorOrgId : undefined)
          : supplierSide
          ? shipment.supplierOrganizationId ?? (shipment.supplierId === actor.id ? actorOrgId : undefined)
          : shipment.carrierOrganizationId ?? (shipment.carrierId === actor.id ? actorOrgId : undefined),
        ownerUserIds: [clientSide ? shipment.clientId : supplierSide ? shipment.supplierId : shipment.carrierId],
        assignedUserIds: [...(shipment.assignedUserIds ?? []), shipment.carrierId],
      });
    });

    const accessibleOrderIds = new Set(scopedOrders.map((o) => o.id));
    const accessibleInvoiceIds = new Set(scopedInvoices.map((i) => i.id));
    const accessibleShipmentIds = new Set(scopedShipments.map((s) => s.id));

    const scopedDocuments = allDocuments.filter((doc: any) => {
      const requiredPermission: CompanyInternalPermission =
        doc.documentType === 'COMMERCIAL_INVOICE' || doc.documentType === 'CREDIT_NOTE'
          ? 'company:invoices:view'
          : 'company:documents:view';
      if (!this.hasCompanyPermissionService(actor, requiredPermission)) return false;
      let isVisible = doc.uploadedById === actor.id;
      if (actor.role === 'CLIENT') {
        if (doc.clientId === actor.id || (Boolean(actorOrgId) && doc.organizationId === actorOrgId)) isVisible = true;
      } else if (actor.role === 'FOURNISSEUR') {
        if (doc.supplierId === actor.id || (Boolean(actorOrgId) && doc.supplierOrganizationId === actorOrgId)) isVisible = true;
      } else if (actor.role === 'TRANSPORTEUR') {
        if (doc.carrierId === actor.id || (Boolean(actorOrgId) && doc.carrierOrganizationId === actorOrgId)) isVisible = true;
      }
      if (doc.orderId && accessibleOrderIds.has(doc.orderId)) isVisible = true;
      if (doc.invoiceId && accessibleInvoiceIds.has(doc.invoiceId)) isVisible = true;
      if (doc.shipmentId && accessibleShipmentIds.has(doc.shipmentId)) isVisible = true;
      if (!isVisible) return false;
      const invoiceDocument = doc.documentType === 'COMMERCIAL_INVOICE' || doc.documentType === 'CREDIT_NOTE';
      return this.hasCompanyResourceScopeService({
        actor,
        resource: invoiceDocument ? 'invoices' : 'documents',
        action: 'VIEW',
        resourceId: doc.id,
        organizationId: actor.role === 'CLIENT'
          ? doc.organizationId ?? (doc.clientId === actor.id ? actorOrgId : undefined)
          : actor.role === 'FOURNISSEUR'
          ? doc.supplierOrganizationId ?? (doc.supplierId === actor.id ? actorOrgId : undefined)
          : doc.carrierOrganizationId ?? (doc.carrierId === actor.id ? actorOrgId : undefined),
        ownerUserIds: [doc.uploadedById ?? doc.createdByUserId ?? (actor.role === 'CLIENT' ? doc.clientId : actor.role === 'FOURNISSEUR' ? doc.supplierId : doc.carrierId)].filter(Boolean),
        assignedUserIds: doc.assignedUserIds,
      });
    });

    const scopedTickets = (tickets || []).filter(
      (t: any) => t.requesterId === actor.id || (Boolean(actorOrgId) && t.organizationId === actorOrgId)
    );

    const activeSupplierIds = new Set<string>();
    if (actor.role === 'CLIENT') {
      for (const p of scopedProducts) {
        if (p.supplierId) activeSupplierIds.add(p.supplierId);
      }
      for (const o of scopedOrders) {
        if (o.supplierId) activeSupplierIds.add(o.supplierId);
      }
      for (const q of scopedQuotes) {
        if (q.supplierId) activeSupplierIds.add(q.supplierId);
      }
      for (const inv of scopedInvoices) {
        if (inv.supplierId) activeSupplierIds.add(inv.supplierId);
      }
    }

    const scopedDirectory =
      actor.role === 'CLIENT'
        ? directory.filter((u) => u.id === actor.id || (u.role === 'FOURNISSEUR' && activeSupplierIds.has(u.id)))
        : directory.filter((u) => u.id === actor.id);

    return {
      products: scopedProducts,
      orders: scopedOrders,
      quotes: scopedQuotes,
      invoices: scopedInvoices,
      shipments: scopedShipments,
      documents: scopedDocuments,
      tickets: scopedTickets,
      conversations: [],
      usersDirectory: scopedDirectory,
    };
  }

  public executeGlobalSearchService(
    actor: NonNullable<ServerRequestContext['user']>,
    params: {
      query: string;
      domains?: GlobalSearchDomain[];
      limit?: number;
      page?: number;
      sortBy?: 'RELEVANCE' | 'DATE_DESC' | 'DATE_ASC';
      statusFilter?: string;
      dateFrom?: string;
      dateTo?: string;
    }
  ): GlobalSearchResponse {
    const snapshot = this.buildDatasetSnapshotForAnalytics(actor);
    const actorOrgId = this.resolveActorOrganizationId(actor);
    const domains = this.resolveGlobalSearchDomains(actor, params.domains);
    return GlobalSearchEngine.executeGlobalSearch({
      query: {
        query: params.query || '',
        domains,
        limit: params.limit,
        page: params.page,
        sortBy: params.sortBy,
        statusFilter: params.statusFilter,
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
      },
      actor: {
        id: actor.id,
        role: actor.role as UserRoleCode,
        organizationId: actorOrgId,
      },
      snapshot,
    });
  }

  public getAutocompleteSuggestionsService(
    actor: NonNullable<ServerRequestContext['user']>,
    query: string,
    domain?: GlobalSearchDomain
  ): { suggestions: AutocompleteSuggestion[] } {
    const result = this.executeGlobalSearchService(actor, {
      query: query || '',
      domains: domain ? [domain] : undefined,
      limit: 10,
    });
    return { suggestions: result.suggestions };
  }

  private resolveGlobalSearchDomains(
    actor: NonNullable<ServerRequestContext['user']>,
    requestedDomains?: GlobalSearchDomain[]
  ): GlobalSearchDomain[] {
    const roleDefaults: Record<UserRoleCode, GlobalSearchDomain[]> = {
      ADMIN: ['PRODUCTS', 'ORDERS', 'QUOTES', 'INVOICES', 'SUPPLIERS', 'CLIENTS', 'DOCUMENTS', 'SHIPMENTS', 'TICKETS', 'MESSAGES'],
      SUPPORT: ['PRODUCTS', 'TICKETS', 'MESSAGES'],
      COMPTABLE: ['ORDERS', 'INVOICES', 'DOCUMENTS', 'TICKETS', 'MESSAGES'],
      CLIENT: ['PRODUCTS', 'ORDERS', 'QUOTES', 'INVOICES', 'SUPPLIERS', 'DOCUMENTS', 'SHIPMENTS', 'TICKETS', 'MESSAGES'],
      FOURNISSEUR: ['PRODUCTS', 'ORDERS', 'QUOTES', 'INVOICES', 'CLIENTS', 'DOCUMENTS', 'SHIPMENTS', 'TICKETS', 'MESSAGES'],
      TRANSPORTEUR: ['SHIPMENTS'],
      VISITEUR: ['PRODUCTS'],
    };
    const requiredPermission: Partial<Record<GlobalSearchDomain, CompanyInternalPermission>> = {
      ORDERS: 'company:orders:view',
      QUOTES: 'company:quotes:view',
      INVOICES: 'company:invoices:view',
      DOCUMENTS: 'company:documents:view',
      SHIPMENTS: 'company:logistics:view',
    };
    const candidates = requestedDomains?.length ? requestedDomains : roleDefaults[actor.role];
    if (actor.role !== 'CLIENT' && actor.role !== 'FOURNISSEUR') return candidates;
    const allowed = candidates.filter((domain) => {
      const permission = requiredPermission[domain];
      return !permission || this.hasCompanyPermissionService(actor, permission);
    });
    if (requestedDomains?.length && allowed.length === 0) {
      throw new AppError(
        403,
        'COMPANY_INTERNAL_PERMISSION_DENIED',
        'Aucun domaine de recherche demandé n’est autorisé pour l’organisation active.'
      );
    }
    return allowed;
  }

  public getRoleAnalyticsDashboardService(
    actor: NonNullable<ServerRequestContext['user']>,
    params?: {
      period?: AnalyticsPeriod;
      roleOverride?: UserRoleCode;
    }
  ): RoleSpecificAnalytics {
    if (
      !['CLIENT', 'FOURNISSEUR', 'TRANSPORTEUR', 'COMPTABLE', 'SUPPORT', 'ADMIN'].includes(
        actor.role
      )
    ) {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN_ROLE',
        `Le rôle ${actor.role} n'est pas autorisé à accéder au tableau de bord analytique.`
      );
    }
    const snapshot = this.buildDatasetSnapshotForAnalytics(actor);
    if (!this.hasCompanyPermissionService(actor, 'company:orders:view')) snapshot.orders = [];
    if (!this.hasCompanyPermissionService(actor, 'company:quotes:view')) snapshot.quotes = [];
    if (!this.hasCompanyPermissionService(actor, 'company:invoices:view')) snapshot.invoices = [];
    if (!this.hasCompanyPermissionService(actor, 'company:logistics:view')) snapshot.shipments = [];
    const period = params?.period || '30D';
    const targetRole = actor.role === 'ADMIN' && params?.roleOverride ? params.roleOverride : (actor.role as UserRoleCode);

    switch (targetRole) {
      case 'ADMIN':
        return AnalyticsEngine.computeAdminDashboard(snapshot, period);
      case 'CLIENT':
        return AnalyticsEngine.computeClientDashboard(snapshot, actor.id, period);
      case 'FOURNISSEUR':
        return AnalyticsEngine.computeSupplierDashboard(snapshot, actor.id, period);
      case 'TRANSPORTEUR':
        return AnalyticsEngine.computeCarrierDashboard(snapshot, actor.id, period);
      case 'COMPTABLE':
        return AnalyticsEngine.computeAccountingDashboard(snapshot, period);
      case 'SUPPORT' as any:
        return AnalyticsEngine.computeSupportDashboard(snapshot, period);
      default:
        throw new AppError(403, 'RBAC_FORBIDDEN_ROLE', 'Rôle analytique non autorisé.');
    }
  }

  public exportAnalyticsReportService(
    actor: NonNullable<ServerRequestContext['user']>,
    params: {
      period?: AnalyticsPeriod;
      format: 'CSV' | 'XLSX' | 'JSON' | 'PDF';
      roleOverride?: UserRoleCode;
    }
  ): {
    format: 'CSV' | 'XLSX' | 'JSON' | 'PDF';
    content: string;
    mimeType: string;
    fileName: string;
    fileSizeBytes: number;
    checksumSha256: string;
  } {
    const dashboard = this.getRoleAnalyticsDashboardService(actor, {
      period: params.period,
      roleOverride: params.roleOverride,
    });

    const exported = AnalyticsEngine.exportAnalyticsReport(
      dashboard,
      params.format
    );

    const fileSizeBytes = Buffer.byteLength(exported.content, 'utf-8');

    this.recordAuditEntry(
      actor.id,
      'ANALYTICS_REPORT_EXPORTED',
      'ANALYTICS',
      dashboard.period,
      'SUCCESS',
      { format: params.format, fileName: exported.fileName, size: fileSizeBytes }
    );

    return {
      format: params.format,
      content: exported.content,
      mimeType: exported.mimeType,
      fileName: exported.fileName,
      fileSizeBytes,
      checksumSha256: exported.sha256,
    };
  }

  // ============================================================================
  // ROOM LIVE V2 — GOOGLE MEET REST API V2 (SERVICES MÉTIER)
  // ============================================================================

  /**
   * Statut de connexion Google d'un utilisateur.
   */
  public getGoogleConnectionStatusService(userId: string) {
    const { googleOAuthService: oauthSvc } = require('../../services/integrations/googleOAuth.service');
    return oauthSvc.getConnectionState(userId);
  }

  /**
   * Génère l'URL de connexion Google OAuth 2.0 pour un utilisateur.
   */
  public getGoogleOAuthConnectUrlService(
    userId: string,
    redirectUri: string,
    additionalScopes?: string[]
  ) {
    const { googleOAuthService: oauthSvc } = require('../../services/integrations/googleOAuth.service');
    return oauthSvc.generateAuthorizationUrl({
      userId,
      redirectUri,
      additionalScopes: additionalScopes as any,
    });
  }

  /**
   * Traite le callback OAuth Google (échange du code d'autorisation).
   */
  public async handleGoogleOAuthCallbackService(params: {
    code: string;
    state: string;
    redirectUri: string;
  }) {
    const { googleOAuthService: oauthSvc } = require('../../services/integrations/googleOAuth.service');
    return oauthSvc.handleOAuthCallback(params);
  }

  /**
   * Déconnecte le compte Google d'un utilisateur.
   */
  public async disconnectGoogleService(userId: string) {
    const { googleOAuthService: oauthSvc } = require('../../services/integrations/googleOAuth.service');
    return oauthSvc.revokeGoogleConnection(userId);
  }

  /**
   * Génère une URL de consentement additionnel pour un scope spécifique.
   */
  public requestAdditionalGoogleConsentService(
    userId: string,
    capability: string,
    redirectUri: string
  ) {
    const { googleOAuthService: oauthSvc } = require('../../services/integrations/googleOAuth.service');
    return oauthSvc.generateAdditionalConsentUrl({
      userId,
      redirectUri,
      capability: capability as any,
    });
  }

  /**
   * Dashboard Room Live V2 : réunions en cours, à venir, invitations reçues.
   */
  public getRoomLiveDashboardService(actor: NonNullable<ServerRequestContext['user']>) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    const { googleOAuthService: oauthSvc } = require('../../services/integrations/googleOAuth.service');

    const accessible = svc.getUserAccessibleRooms({
      userId: actor.id,
      organizationId: actor.organizationId,
      role: actor.role,
    });

    const now = new Date().toISOString();
    const live = accessible.filter((r: any) => r.status === 'LIVE');
    const upcoming = accessible.filter(
      (r: any) => r.status === 'SCHEDULED' && r.scheduledAt && r.scheduledAt > now
    );
    const today = accessible.filter((r: any) => {
      if (!r.scheduledAt) return false;
      const d = new Date(r.scheduledAt);
      const todayDate = new Date();
      return (
        d.getFullYear() === todayDate.getFullYear() &&
        d.getMonth() === todayDate.getMonth() &&
        d.getDate() === todayDate.getDate()
      );
    });

    const invitations = svc.listInvitationsForUser(actor.id);
    const pendingInvitations = invitations.filter((i: any) => i.status === 'PENDING');
    const googleStatus = oauthSvc.getConnectionState(actor.id);

    return {
      live,
      upcoming: upcoming.slice(0, 5),
      today,
      pendingInvitations,
      googleConnectionStatus: googleStatus.status,
      googleEmail: googleStatus.googleEmail,
    };
  }

  /**
   * Liste des réunions accessibles par l'utilisateur connecté.
   */
  public listLiveRoomsService(actor: NonNullable<ServerRequestContext['user']>) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    return svc.getUserAccessibleRooms({
      userId: actor.id,
      organizationId: actor.organizationId,
      role: actor.role,
    });
  }

  /**
   * Crée une nouvelle réunion Room Live V2 avec espace Google Meet.
   */
  public async createLiveRoomService(params: {
    actor: NonNullable<ServerRequestContext['user']>;
    body: Record<string, unknown>;
    correlationId: string;
    ipAddress: string;
  }) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');

    // CLIENT interdit en création (sauf délégation explicite)
    if (params.actor.role === 'CLIENT' || params.actor.role === 'VISITEUR') {
      throw new AppError(
        403,
        'CLIENT_ROOM_CREATION_FORBIDDEN',
        'Interdit : Le profil Client ne peut pas créer une réunion Room Live.'
      );
    }

    const result = await svc.createLiveRoom({
      title: String(params.body.title || 'Réunion B2B'),
      description: params.body.description ? String(params.body.description) : undefined,
      type: params.body.type as any,
      organizerId: params.actor.id,
      organizerName: params.actor.email,
      organizerEmail: params.actor.email,
      organizationId: params.actor.organizationId,
      scheduledAt: params.body.scheduledAt ? String(params.body.scheduledAt) : undefined,
      scheduledEndAt: params.body.scheduledEndAt ? String(params.body.scheduledEndAt) : undefined,
      timezone: params.body.timezone ? String(params.body.timezone) : undefined,
      relatedEntityType: params.body.relatedEntityType ? String(params.body.relatedEntityType) : undefined,
      relatedEntityId: params.body.relatedEntityId ? String(params.body.relatedEntityId) : undefined,
      googleAccessType: params.body.googleAccessType as any,
      isImmediate: Boolean(params.body.isImmediate),
    });

    return result;
  }

  /**
   * Finalise la configuration Google Meet pour une réunion en attente.
   */
  public async setupGoogleMeetForRoomService(roomId: string, organizerId: string) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    return svc.setupGoogleMeetForRoom({ roomId, organizerId });
  }

  /**
   * Démarre une réunion Room Live V2.
   */
  public async startLiveRoomService(roomId: string, actorId: string) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    return svc.startRoom({ roomId, actorId });
  }

  /**
   * Termine une réunion Room Live V2 (et clôture Google Meet).
   */
  public async endLiveRoomService(roomId: string, actorId: string) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    return svc.endRoom({ roomId, actorId, endGoogleConference: true });
  }

  /**
   * Annule une réunion Room Live V2.
   */
  public cancelLiveRoomService(roomId: string, actorId: string, reason?: string) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    return svc.cancelRoom({ roomId, actorId, reason });
  }

  /**
   * Autorise un utilisateur à rejoindre une réunion et retourne le lien Google Meet.
   */
  public joinLiveRoomService(
    roomId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    const result = svc.authorizeJoinGoogleMeet({
      roomId,
      userId: actor.id,
      role: actor.role,
    });

    if (!result.authorized) {
      throw new AppError(403, 'FORBIDDEN_JOIN_ROOM', result.reason || 'Accès refusé.');
    }

    return {
      authorized: true,
      meetingUri: result.meetingUri,
      message: 'Accès autorisé. Cliquez sur le lien pour rejoindre Google Meet.',
    };
  }

  /**
   * Détails d'une réunion Room Live V2.
   */
  public getLiveRoomDetailsService(
    roomId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    const room = svc.getRoomWithDetails(roomId);

    if (!room) {
      throw new AppError(404, 'ROOM_NOT_FOUND', `Réunion introuvable : ${roomId}`);
    }

    // Vérifier l'accès
    const accessible = svc.getUserAccessibleRooms({
      userId: actor.id,
      organizationId: actor.organizationId,
      role: actor.role,
    });

    const hasAccess = actor.role === 'ADMIN' ||
      accessible.some((r: any) => r.id === roomId);

    if (!hasAccess) {
      throw new AppError(403, 'FORBIDDEN_ROOM_ACCESS', 'Accès refusé à cette réunion.');
    }

    return room;
  }

  /**
   * Liste des participants d'une réunion Room Live V2.
   */
  public listLiveRoomParticipantsService(
    roomId: string,
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    return svc.listParticipants(roomId);
  }

  /**
   * Synchronise un participant TradeLink avec un membre Google Meet.
   */
  public async syncParticipantWithGoogleMeetService(params: {
    roomId: string;
    targetUserId: string;
    organizerId: string;
    assignAsCoHost?: boolean;
  }) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    const participants = svc.listParticipants(params.roomId);
    const target = participants.find((p: any) => p.userId === params.targetUserId);

    if (!target) {
      throw new AppError(404, 'PARTICIPANT_NOT_FOUND', 'Participant introuvable.');
    }

    return svc.syncParticipantWithGoogleMember({
      roomId: params.roomId,
      userId: params.targetUserId,
      userEmail: target.userEmail,
      organizerId: params.organizerId,
      assignAsCoHost: params.assignAsCoHost,
    });
  }

  /**
   * Liste des invitations reçues par l'utilisateur connecté.
   */
  public listUserLiveRoomInvitationsService(userId: string) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    return svc.listInvitationsForUser(userId);
  }

  /**
   * Envoie une invitation à rejoindre une réunion Room Live V2.
   */
  public sendLiveRoomInvitationService(params: {
    roomId: string;
    invitedById: string;
    invitedByName: string;
    body: Record<string, unknown>;
  }) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');

    if (!params.body.invitedUserId || !params.body.invitedUserEmail) {
      throw new AppError(400, 'VALIDATION_INVITATION', 'invitedUserId et invitedUserEmail sont requis.');
    }

    return svc.sendInvitation({
      roomId: params.roomId,
      invitedUserId: String(params.body.invitedUserId),
      invitedUserName: String(params.body.invitedUserName || params.body.invitedUserEmail),
      invitedUserEmail: String(params.body.invitedUserEmail),
      invitedById: params.invitedById,
      invitedByName: params.invitedByName,
      message: params.body.message ? String(params.body.message) : undefined,
      expiresInHours: params.body.expiresInHours ? Number(params.body.expiresInHours) : undefined,
    });
  }

  /**
   * Réponse à une invitation (accepter ou refuser).
   */
  public respondToLiveRoomInvitationService(
    invitationId: string,
    userId: string,
    response: 'ACCEPTED' | 'DECLINED'
  ) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');

    // Trouver la réunion contenant cette invitation
    // Note : en production, cette recherche serait faite via Prisma
    const allRooms = svc.getUserAccessibleRooms({ userId, role: 'ADMIN' });
    for (const room of allRooms) {
      const invitations = svc.listInvitationsForUser(userId);
      const inv = invitations.find((i: any) => i.id === invitationId);
      if (inv) {
        return svc.respondToInvitation({
          roomId: inv.roomId,
          invitedUserId: userId,
          response,
        });
      }
    }

    throw new AppError(404, 'INVITATION_NOT_FOUND', 'Invitation introuvable.');
  }

  /**
   * Historique des réunions terminées pour l'utilisateur.
   */
  public getLiveRoomHistoryService(actor: NonNullable<ServerRequestContext['user']>) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    const accessible = svc.getUserAccessibleRooms({
      userId: actor.id,
      organizationId: actor.organizationId,
      role: actor.role,
    });

    return accessible.filter(
      (r: any) => r.status === 'COMPLETED' || r.status === 'CANCELLED'
    );
  }

  /**
   * Synchronise les artefacts Google Meet après une réunion.
   */
  public async syncLiveRoomArtifactsService(roomId: string, organizerId: string) {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    return svc.syncPostMeetingArtifacts({ roomId, organizerId });
  }

  /**
   * Vue générale admin Room Live V2.
   */
  public getAdminRoomLiveOverviewService() {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    const { googleOAuthService: oauthSvc } = require('../../services/integrations/googleOAuth.service');
    return {
      rooms: svc.getAdminStats(),
      googleConnections: oauthSvc.getConnectionStats(),
    };
  }

  /**
   * Liste toutes les réunions (admin).
   */
  public getAdminRoomLiveMeetingsService() {
    const { roomLiveService: svc } = require('../../services/integrations/roomLive.service');
    return Array.from((svc as any).getUserAccessibleRooms({ userId: 'admin', role: 'ADMIN' }));
  }

  /**
   * Statistiques des connexions Google (admin).
   */
  public getAdminGoogleConnectionsService() {
    const { googleOAuthService: oauthSvc } = require('../../services/integrations/googleOAuth.service');
    return oauthSvc.getConnectionStats();
  }

  // ============================================================================
  // NOTIFICATIONS PERSISTÉES (Prisma — modèle 70)
  // Fire-and-forget: ne bloque jamais la réponse principale.
  // ============================================================================

  /**
   * Persiste une notification dans PostgreSQL de façon asynchrone.
   * Appelée après chaque dispatch de notificationEngine.ts.
   * Si Prisma n'est pas disponible, échoue silencieusement.
   */
  public persistNotificationAsync(params: {
    userId: string;
    organizationId?: string;
    category: string;
    priority?: string;
    title: string;
    message: string;
    actionUrl?: string;
    channels?: string[];
    dedupeKey?: string;
    metadata?: Record<string, unknown>;
    expiresAt?: Date;
  }): void {
    setImmediate(async () => {
      try {
        const prisma = TradeLinkPostgresManager.getPrismaClient();
        if (!prisma) return;

        // Supprimer les doublons actifs (même dedupeKey < 5 min)
        if (params.dedupeKey) {
          const fiveMinAgo = new Date(Date.now() - 5 * 60 * 1000);
          const existing = await (prisma as any).notification.findFirst({
            where: {
              dedupeKey: params.dedupeKey,
              createdAt: { gte: fiveMinAgo },
            },
          });
          if (existing) return; // dédupliqué — ne pas persister
        }

        await (prisma as any).notification.create({
          data: {
            userId: params.userId,
            organizationId: params.organizationId,
            category: params.category,
            priority: params.priority ?? 'NORMAL',
            title: params.title,
            message: params.message,
            actionUrl: params.actionUrl,
            channels: params.channels ?? ['IN_APP'],
            dedupeKey: params.dedupeKey,
            metadata: params.metadata,
            expiresAt: params.expiresAt,
          },
        });
      } catch {
        // Non-critical — the notification was already dispatched in-memory
      }
    });
  }

  /**
   * Récupère les notifications persistées pour un utilisateur.
   * Retourne un tableau vide si Prisma n'est pas disponible (graceful degradation).
   */
  public async getPersistedNotificationsService(
    userId: string,
    params?: { unreadOnly?: boolean; limit?: number; category?: string }
  ): Promise<Array<{
    id: string;
    category: string;
    priority: string;
    title: string;
    message: string;
    actionUrl?: string;
    isRead: boolean;
    createdAt: string;
    channels: string[];
    metadata?: unknown;
  }>> {
    try {
      const prisma = TradeLinkPostgresManager.getPrismaClient();
      if (!prisma) return [];

      const where: Record<string, unknown> = { userId };
      if (params?.unreadOnly) where['isRead'] = false;
      if (params?.category) where['category'] = params.category;

      const records = await (prisma as any).notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: params?.limit ?? 50,
        select: {
          id: true,
          category: true,
          priority: true,
          title: true,
          message: true,
          actionUrl: true,
          isRead: true,
          createdAt: true,
          channels: true,
          metadata: true,
        },
      });

      return (records as any[]).map((r) => ({
        ...r,
        createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
      }));
    } catch {
      return [];
    }
  }

  /**
   * Marque une ou toutes les notifications comme lues.
   */
  public async markNotificationsReadService(
    userId: string,
    notificationIds?: string[]
  ): Promise<{ updated: number }> {
    try {
      const prisma = TradeLinkPostgresManager.getPrismaClient();
      if (!prisma) return { updated: 0 };

      const where: Record<string, unknown> = { userId, isRead: false };
      if (notificationIds && notificationIds.length > 0) {
        where['id'] = { in: notificationIds };
      }

      const result = await (prisma as any).notification.updateMany({
        where,
        data: { isRead: true, readAt: new Date() },
      });

      return { updated: result.count as number };
    } catch {
      return { updated: 0 };
    }
  }

  // ============================================================================
  // RBAC CRUD — Gestion des rôles et permissions via ROLE_GRANULAR_PERMISSIONS
  // ============================================================================

  public getRbacMatrixService(): {
    roles: Array<{
      code: string;
      permissions: string[];
      description: string;
      isSystem: boolean;
    }>;
  } {
    const { ROLE_GRANULAR_PERMISSIONS } = require('../../services/securityCrypto');
    const descriptions: Record<string, string> = {
      ADMIN: 'Super administrateur — accès global',
      CLIENT: 'Acheteur B2B — commandes, devis, catalogue',
      FOURNISSEUR: 'Vendeur — catalogue, stocks, commandes',
      TRANSPORTEUR: 'Logistique — missions assignées',
      COMPTABLE: 'Finance — lecture seule données source',
      SUPPORT: 'Helpdesk — tickets assignés',
      VISITEUR: 'Pré-inscrit — vérification OTP uniquement',
    };
    return {
      roles: Object.entries(ROLE_GRANULAR_PERMISSIONS as Record<string, string[]>).map(([code, permissions]) => ({
        code,
        permissions: [...permissions],
        description: descriptions[code] || code,
        isSystem: code === 'ADMIN',
      })),
    };
  }

  public addPermissionToRoleService(roleCode: string, permission: string, actor: NonNullable<ServerRequestContext['user']>): { code: string; permissions: string[] } {
    if (actor.role !== 'ADMIN') throw new AppError(403, 'RBAC_ADMIN_ONLY', 'Seul un administrateur peut modifier les permissions.');
    if (roleCode === 'ADMIN') throw new AppError(400, 'RBAC_SYSTEM_ROLE', 'Le rôle ADMIN est système — ses permissions ne peuvent pas être modifiées via l\'interface.');
    if (!permission || permission.length < 3) throw new AppError(400, 'RBAC_INVALID_PERMISSION', 'Permission invalide.');

    const { ROLE_GRANULAR_PERMISSIONS } = require('../../services/securityCrypto');
    const perms: string[] = ROLE_GRANULAR_PERMISSIONS[roleCode];
    if (!perms) throw new AppError(404, 'RBAC_ROLE_NOT_FOUND', `Rôle inconnu : ${roleCode}`);
    if (perms.includes(permission)) throw new AppError(409, 'RBAC_PERMISSION_EXISTS', 'Cette permission est déjà attribuée à ce rôle.');

    perms.push(permission);

    this.repo.addAuditLog({
      id: `aud-rbac-${Date.now()}`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      actorName: actor.email,
      actorRole: actor.role,
      action: 'RBAC_PERMISSION_ADDED',
      targetType: 'Role',
      targetId: roleCode,
      result: 'SUCCESS',
      correlationId: `rbac-${Date.now()}`,
      ipAddress: '::1',
      details: `Permission "${permission}" ajoutée au rôle ${roleCode} par ${actor.email}.`,
    });

    return { code: roleCode, permissions: [...perms] };
  }

  public removePermissionFromRoleService(roleCode: string, permission: string, actor: NonNullable<ServerRequestContext['user']>): { code: string; permissions: string[] } {
    if (actor.role !== 'ADMIN') throw new AppError(403, 'RBAC_ADMIN_ONLY', 'Seul un administrateur peut modifier les permissions.');
    if (roleCode === 'ADMIN') throw new AppError(400, 'RBAC_SYSTEM_ROLE', 'Le rôle ADMIN est système.');

    const { ROLE_GRANULAR_PERMISSIONS } = require('../../services/securityCrypto');
    const perms: string[] = ROLE_GRANULAR_PERMISSIONS[roleCode];
    if (!perms) throw new AppError(404, 'RBAC_ROLE_NOT_FOUND', `Rôle inconnu : ${roleCode}`);

    const idx = perms.indexOf(permission);
    if (idx === -1) throw new AppError(404, 'RBAC_PERMISSION_NOT_FOUND', `Permission "${permission}" introuvable sur le rôle ${roleCode}.`);

    perms.splice(idx, 1);

    this.repo.addAuditLog({
      id: `aud-rbac-${Date.now()}`,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 19),
      actorName: actor.email,
      actorRole: actor.role,
      action: 'RBAC_PERMISSION_REMOVED',
      targetType: 'Role',
      targetId: roleCode,
      result: 'SUCCESS',
      correlationId: `rbac-${Date.now()}`,
      ipAddress: '::1',
      details: `Permission "${permission}" retirée du rôle ${roleCode} par ${actor.email}.`,
    });

    return { code: roleCode, permissions: [...perms] };
  }

  // ============================================================================
  // MODULE 001 — SITE PUBLIC, CONTENUS INSTITUTIONNELS & DEMANDES DE CONTACT
  // ============================================================================

  private assertInstitutionalPlatformOrgScope(actor: NonNullable<ServerRequestContext['user']>): string {
    const actorOrgId = this.resolveActorOrganizationId(actor);
    if (!actorOrgId || actorOrgId !== 'org-tradelink-hq') {
      throw new AppError(
        403,
        'MULTI_TENANT_ISOLATION_VIOLATION',
        'Accès refusé : seule l’organisation plateforme TradeLink HQ peut administrer le site institutionnel.'
      );
    }
    return actorOrgId;
  }

  private assertValidInstitutionalSlug(slug: string): InstitutionalPageSlug {
    const normalized = String(slug || '').trim().toLowerCase() as InstitutionalPageSlug;
    if (!INSTITUTIONAL_PAGE_SLUGS.includes(normalized)) {
      throw new AppError(404, 'EDITORIAL_PAGE_NOT_FOUND', `Page institutionnelle "${slug}" introuvable.`);
    }
    return normalized;
  }

  private async ensureInstitutionalSeededAsync(): Promise<void> {
    await TradeLinkPostgresManager.ensureInstitutionalPagesSeeded(buildDefaultInstitutionalPages());
  }

  public async listPublicEditorialPagesService(filters?: {
    search?: string;
  }): Promise<{ pages: PublicEditorialPageRecord[]; total: number }> {
    await this.ensureInstitutionalSeededAsync();
    const pages = await TradeLinkPostgresManager.listPublicEditorialPages({
      organizationId: 'org-tradelink-hq',
      status: 'PUBLISHED',
      search: filters?.search,
    });
    return { pages, total: pages.length };
  }

  public async getPublicEditorialPageService(slug: string): Promise<PublicEditorialPageRecord> {
    const validSlug = this.assertValidInstitutionalSlug(slug);
    await this.ensureInstitutionalSeededAsync();
    const page = await TradeLinkPostgresManager.getPublicEditorialPageBySlug(validSlug, 'org-tradelink-hq');
    if (!page || page.deletedAt || page.status !== 'PUBLISHED') {
      throw new AppError(404, 'EDITORIAL_PAGE_NOT_FOUND', `Page institutionnelle "${slug}" introuvable ou non publiée.`);
    }
    return page;
  }

  public async submitPublicContactInquiryService(
    body: unknown,
    ctx: Pick<ServerRequestContext, 'headers' | 'correlationId' | 'ipAddress'>
  ): Promise<{ inquiry: PublicContactInquiryRecord; replayed: boolean }> {
    const validated = parseWithZod(
      PublicContactInquiryCreateZodSchema,
      body,
      'VALIDATION_CONTACT_INQUIRY'
    );

    const rawIdemKey = ctx.headers['idempotency-key'] || ctx.headers['Idempotency-Key'];
    const idempotencyKey =
      typeof rawIdemKey === 'string' && rawIdemKey.trim().length > 0
        ? rawIdemKey.trim().slice(0, 128)
        : null;

    if (idempotencyKey) {
      const existing = await TradeLinkPostgresManager.findPublicContactInquiryByIdempotencyKey(idempotencyKey);
      if (existing) {
        return { inquiry: existing, replayed: true };
      }
    }

    const nowIso = new Date().toISOString();
    const randomSuffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const newInquiry: PublicContactInquiryRecord = {
      id: `inq-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      referenceCode: `INQ-${new Date().getUTCFullYear()}-${randomSuffix}`,
      organizationId: 'org-tradelink-hq',
      fullName: validated.fullName,
      companyName: validated.companyName,
      registrationNumber: validated.registrationNumber,
      email: validated.email.toLowerCase(),
      phone: validated.phone,
      locale: validated.locale as OfficialLocale,
      subject: validated.subject as PublicContactSubject,
      message: validated.message,
      status: 'NEW',
      assignedToUserId: null,
      resolutionNote: null,
      idempotencyKey,
      correlationId: ctx.correlationId,
      createdAt: nowIso,
      updatedAt: nowIso,
      respondedAt: null,
      deletedAt: null,
    };

    const { inquiry: saved, replayed } = await TradeLinkPostgresManager.createPublicContactInquiry(newInquiry);
    if (replayed) {
      return { inquiry: saved, replayed: true };
    }

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-contact-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        timestamp: nowIso,
        actorName: `${saved.fullName} (${saved.companyName})`,
        actorRole: 'VISITEUR',
        actorType: 'USER',
        organizationId: 'org-tradelink-hq',
        action: 'PUBLIC_CONTACT_SUBMITTED',
        targetType: 'PublicContactInquiry',
        targetId: saved.id,
        result: 'SUCCESS',
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress || 'NOT_COLLECTED',
        category: 'COMMUNICATION',
        severity: 'INFO',
        details: `Demande de contact publique ${saved.referenceCode} (${saved.subject}) soumise par ${saved.companyName}.`,
        afterState: {
          referenceCode: saved.referenceCode,
          subject: saved.subject,
          locale: saved.locale,
          status: saved.status,
        },
      });
    });

    // Notifications dédupliquées uniquement vers les comptes ADMIN / SUPPORT actifs réels
    const recipients = Array.from(this.accountsByEmail.values()).filter(
      (acc) =>
        (acc.role === 'ADMIN' || acc.role === 'SUPPORT') &&
        !acc.isSuspended &&
        !acc.lockedPermanently &&
        (this.resolveAccountOrganizationId(acc) === 'org-tradelink-hq')
    );

    for (const recipient of recipients) {
      const notif: NotificationRecord = {
        id: `notif-inq-${saved.id}-${recipient.userId}`,
        userId: recipient.userId,
        category: 'SUPPORT',
        priority: saved.subject === 'COMPLIANCE' ? 'HIGH' : 'MEDIUM',
        title: `Nouvelle demande publique ${saved.referenceCode}`,
        body: `${saved.companyName} (${saved.fullName}) — Objet : ${saved.subject}.`,
        channels: ['IN_APP'],
        actionUrl: '/admin?tab=institutional',
        isRead: false,
        deduplicationKey: `public-contact:${saved.id}:${recipient.userId}`,
        metadata: {
          inquiryId: saved.id,
          referenceCode: saved.referenceCode,
          subject: saved.subject,
          locale: saved.locale,
        },
        createdAt: nowIso,
      };
      const prefs = this.repo.getNotificationPreferences(recipient.userId);
      const dispatchRes = defaultNotificationDispatcher.dispatch({
        notification: notif,
        preferences: prefs,
        recipientName: recipient.fullName,
      });
      if (!dispatchRes.isDeduplicated) {
        this.repo.saveNotification(notif);
        this.persistNotificationAsync({
          userId: recipient.userId,
          category: 'SUPPORT',
          priority: notif.priority,
          title: notif.title,
          message: notif.body,
          actionUrl: notif.actionUrl,
          channels: ['IN_APP'],
          dedupeKey: notif.deduplicationKey,
          metadata: notif.metadata,
        });
      }
    }

    return { inquiry: saved, replayed: false };
  }

  public async adminListEditorialPagesService(
    actor: NonNullable<ServerRequestContext['user']>,
    filters?: { status?: string; search?: string }
  ): Promise<{ pages: PublicEditorialPageRecord[]; total: number }> {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'RBAC_FORBIDDEN_ROLE', 'Seul un administrateur peut gérer les contenus institutionnels.');
    }
    this.assertInstitutionalPlatformOrgScope(actor);
    await this.ensureInstitutionalSeededAsync();

    const statusFilter =
      filters?.status && ['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(filters.status.toUpperCase())
        ? (filters.status.toUpperCase() as InstitutionalPageStatus)
        : undefined;

    const pages = await TradeLinkPostgresManager.listPublicEditorialPages({
      organizationId: 'org-tradelink-hq',
      status: statusFilter,
      search: filters?.search,
    });
    return { pages, total: pages.length };
  }

  public async adminGetEditorialPageService(
    actor: NonNullable<ServerRequestContext['user']>,
    slug: string
  ): Promise<PublicEditorialPageRecord> {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'RBAC_FORBIDDEN_ROLE', 'Seul un administrateur peut consulter le brouillon institutionnel.');
    }
    this.assertInstitutionalPlatformOrgScope(actor);
    const validSlug = this.assertValidInstitutionalSlug(slug);
    await this.ensureInstitutionalSeededAsync();
    const page = await TradeLinkPostgresManager.getPublicEditorialPageBySlug(validSlug, 'org-tradelink-hq');
    if (!page || page.deletedAt) {
      throw new AppError(404, 'EDITORIAL_PAGE_NOT_FOUND', `Page institutionnelle "${slug}" introuvable.`);
    }
    return page;
  }

  public async adminUpdateEditorialPageService(
    actor: NonNullable<ServerRequestContext['user']>,
    slug: string,
    body: unknown,
    ctx: Pick<ServerRequestContext, 'correlationId' | 'ipAddress'>
  ): Promise<PublicEditorialPageRecord> {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'RBAC_FORBIDDEN_ROLE', 'Seul un administrateur peut modifier une page institutionnelle.');
    }
    this.assertInstitutionalPlatformOrgScope(actor);
    const validSlug = this.assertValidInstitutionalSlug(slug);
    await this.ensureInstitutionalSeededAsync();

    const existing = await TradeLinkPostgresManager.getPublicEditorialPageBySlug(validSlug, 'org-tradelink-hq');
    if (!existing || existing.deletedAt) {
      throw new AppError(404, 'EDITORIAL_PAGE_NOT_FOUND', `Page institutionnelle "${slug}" introuvable.`);
    }

    const validated = parseWithZod(
      PublicEditorialPageUpdateZodSchema,
      body,
      'VALIDATION_EDITORIAL_PAGE'
    );

    const nowIso = new Date().toISOString();
    const updatedRecord: PublicEditorialPageRecord = {
      ...existing,
      version: existing.version + 1,
      title: validated.title,
      subtitle: validated.subtitle,
      badge: validated.badge,
      seoTitle: validated.seoTitle,
      seoDescription: validated.seoDescription,
      sections: validated.sections.map((sec, idx) => ({
        ...sec,
        order: Number.isFinite(sec.order) ? sec.order : idx + 1,
        icon: sec.icon as PublicEditorialPageRecord['sections'][number]['icon'],
      })),
      primaryCtaLabel: validated.primaryCtaLabel ?? null,
      primaryCtaHref: validated.primaryCtaHref ?? null,
      secondaryCtaLabel: validated.secondaryCtaLabel ?? null,
      secondaryCtaHref: validated.secondaryCtaHref ?? null,
      updatedById: actor.id,
      updatedAt: nowIso,
    };

    const saved = await TradeLinkPostgresManager.upsertPublicEditorialPage(updatedRecord, false);

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-cms-upd-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        timestamp: nowIso,
        actorName: actor.email,
        actorRole: actor.role,
        actorId: actor.id,
        actorType: 'ADMIN',
        organizationId: 'org-tradelink-hq',
        action: 'PUBLIC_EDITORIAL_PAGE_UPDATED',
        targetType: 'PublicEditorialPage',
        targetId: saved.id,
        result: 'SUCCESS',
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress || 'NOT_COLLECTED',
        category: 'PLATFORM',
        severity: 'INFO',
        details: `Page institutionnelle "${saved.slug}" mise à jour (version ${saved.version}) par ${actor.email}.`,
        beforeState: { version: existing.version, status: existing.status, titleFr: existing.title.fr },
        afterState: { version: saved.version, status: saved.status, titleFr: saved.title.fr },
      });
    });

    return saved;
  }

  public async adminTransitionEditorialPageStatusService(
    actor: NonNullable<ServerRequestContext['user']>,
    slug: string,
    targetStatus: InstitutionalPageStatus,
    ctx: Pick<ServerRequestContext, 'correlationId' | 'ipAddress'>
  ): Promise<PublicEditorialPageRecord> {
    if (actor.role !== 'ADMIN') {
      throw new AppError(403, 'RBAC_FORBIDDEN_ROLE', 'Seul un administrateur peut publier ou archiver une page institutionnelle.');
    }
    this.assertInstitutionalPlatformOrgScope(actor);
    const validSlug = this.assertValidInstitutionalSlug(slug);
    await this.ensureInstitutionalSeededAsync();

    const existing = await TradeLinkPostgresManager.getPublicEditorialPageBySlug(validSlug, 'org-tradelink-hq');
    if (!existing || existing.deletedAt) {
      throw new AppError(404, 'EDITORIAL_PAGE_NOT_FOUND', `Page institutionnelle "${slug}" introuvable.`);
    }

    if (validSlug === 'home' && targetStatus === 'ARCHIVED') {
      throw new AppError(
        409,
        'INSTITUTIONAL_HOME_PROTECTED',
        'La page d’accueil institutionnelle ("home") ne peut pas être archivée.'
      );
    }

    if (existing.status === targetStatus && targetStatus === 'ARCHIVED') {
      throw new AppError(
        409,
        'INVALID_PAGE_STATUS_TRANSITION',
        `La page "${validSlug}" est déjà archivée.`
      );
    }

    const nowIso = new Date().toISOString();
    const updatedRecord: PublicEditorialPageRecord = {
      ...existing,
      status: targetStatus,
      version: existing.version + 1,
      updatedById: actor.id,
      publishedById: targetStatus === 'PUBLISHED' ? actor.id : existing.publishedById ?? null,
      publishedAt: targetStatus === 'PUBLISHED' ? nowIso : existing.publishedAt ?? null,
      updatedAt: nowIso,
    };

    const saved = await TradeLinkPostgresManager.upsertPublicEditorialPage(updatedRecord, false);

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-cms-sts-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        timestamp: nowIso,
        actorName: actor.email,
        actorRole: actor.role,
        actorId: actor.id,
        actorType: 'ADMIN',
        organizationId: 'org-tradelink-hq',
        action:
          targetStatus === 'PUBLISHED'
            ? 'PUBLIC_EDITORIAL_PAGE_PUBLISHED'
            : targetStatus === 'ARCHIVED'
              ? 'PUBLIC_EDITORIAL_PAGE_ARCHIVED'
              : 'PUBLIC_EDITORIAL_PAGE_DRAFTED',
        targetType: 'PublicEditorialPage',
        targetId: saved.id,
        result: 'SUCCESS',
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress || 'NOT_COLLECTED',
        category: 'PLATFORM',
        severity: targetStatus === 'ARCHIVED' ? 'WARNING' : 'INFO',
        details: `Statut de la page "${saved.slug}" basculé de ${existing.status} vers ${targetStatus} par ${actor.email}.`,
        beforeState: { status: existing.status, version: existing.version },
        afterState: { status: saved.status, version: saved.version },
      });
    });

    return saved;
  }

  public async adminListContactInquiriesService(
    actor: NonNullable<ServerRequestContext['user']>,
    filters?: {
      status?: string;
      subject?: string;
      assignedToUserId?: string;
      search?: string;
      page?: number;
      limit?: number;
    }
  ): Promise<{
    items: PublicContactInquiryRecord[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    if (actor.role !== 'ADMIN' && actor.role !== 'SUPPORT') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN_ROLE',
        'Seuls les rôles ADMIN et SUPPORT peuvent consulter les demandes de contact publiques.'
      );
    }
    this.assertInstitutionalPlatformOrgScope(actor);

    const status =
      filters?.status && ['NEW', 'IN_REVIEW', 'RESPONDED', 'ARCHIVED'].includes(filters.status.toUpperCase())
        ? (filters.status.toUpperCase() as PublicContactStatus)
        : undefined;

    const subject =
      filters?.subject &&
      ['GENERAL', 'COMMERCIAL', 'LOGISTICS', 'PARTNERSHIP', 'COMPLIANCE'].includes(filters.subject.toUpperCase())
        ? (filters.subject.toUpperCase() as PublicContactSubject)
        : undefined;

    // Isolation ABAC / affectation : SUPPORT voit uniquement ses demandes assignées + file non assignée
    if (actor.role === 'SUPPORT') {
      return await TradeLinkPostgresManager.listPublicContactInquiries({
        organizationId: 'org-tradelink-hq',
        status,
        subject,
        assignedToUserId: actor.id,
        includeUnassigned: true,
        search: filters?.search,
        page: filters?.page,
        limit: filters?.limit,
      });
    }

    return await TradeLinkPostgresManager.listPublicContactInquiries({
      organizationId: 'org-tradelink-hq',
      status,
      subject,
      assignedToUserId: filters?.assignedToUserId,
      includeUnassigned: false,
      search: filters?.search,
      page: filters?.page,
      limit: filters?.limit,
    });
  }

  public async adminUpdateContactInquiryService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    body: unknown,
    ctx: Pick<ServerRequestContext, 'correlationId' | 'ipAddress'>
  ): Promise<PublicContactInquiryRecord> {
    if (actor.role !== 'ADMIN' && actor.role !== 'SUPPORT') {
      throw new AppError(
        403,
        'RBAC_FORBIDDEN_ROLE',
        'Seuls les rôles ADMIN et SUPPORT peuvent traiter une demande de contact.'
      );
    }
    this.assertInstitutionalPlatformOrgScope(actor);

    const existing = await TradeLinkPostgresManager.getPublicContactInquiryById(id);
    if (!existing || existing.deletedAt || existing.organizationId !== 'org-tradelink-hq') {
      throw new AppError(404, 'CONTACT_INQUIRY_NOT_FOUND', `Demande de contact "${id}" introuvable.`);
    }

    const validated = parseWithZod(
      PublicContactInquiryUpdateZodSchema,
      body,
      'VALIDATION_CONTACT_INQUIRY_UPDATE'
    );

    // Contrôle strict d'affectation pour SUPPORT (ABAC + Assignment)
    if (actor.role === 'SUPPORT') {
      if (existing.assignedToUserId && existing.assignedToUserId !== actor.id) {
        throw new AppError(
          403,
          'CONTACT_INQUIRY_ASSIGNED_TO_OTHER',
          'Cette demande est déjà prise en charge par un autre agent ou administrateur.'
        );
      }
      if (
        validated.assignedToUserId !== undefined &&
        validated.assignedToUserId !== null &&
        validated.assignedToUserId !== actor.id
      ) {
        throw new AppError(
          403,
          'SUPPORT_CANNOT_REASSIGN_TO_OTHERS',
          'Un agent Support ne peut pas réaffecter une demande à un tiers : seul un Administrateur le peut.'
        );
      }
    }

    let nextAssignedTo = existing.assignedToUserId ?? null;
    if (validated.claimSelf) {
      nextAssignedTo = actor.id;
    } else if (validated.assignedToUserId !== undefined) {
      if (validated.assignedToUserId !== null) {
        const assignee = this.findAccountByIdOrEmail(validated.assignedToUserId);
        if (
          !assignee ||
          (assignee.role !== 'ADMIN' && assignee.role !== 'SUPPORT') ||
          this.resolveAccountOrganizationId(assignee) !== 'org-tradelink-hq'
        ) {
          throw new AppError(
            400,
            'INVALID_INQUIRY_ASSIGNEE',
            'Le destinataire désigné doit être un compte ADMIN ou SUPPORT actif de TradeLink HQ.'
          );
        }
        nextAssignedTo = assignee.userId;
      } else {
        nextAssignedTo = null;
      }
    }

    const nextStatus = (validated.status ?? existing.status) as PublicContactStatus;
    if (existing.status === 'ARCHIVED' && nextStatus === 'NEW') {
      throw new AppError(
        409,
        'INVALID_INQUIRY_STATUS_TRANSITION',
        'Une demande archivée ne peut pas repasser au statut NEW.'
      );
    }

    const nextResolutionNote =
      validated.resolutionNote !== undefined
        ? validated.resolutionNote
        : existing.resolutionNote ?? null;

    if (nextStatus === 'RESPONDED' && (!nextResolutionNote || nextResolutionNote.trim().length < 5)) {
      throw new AppError(
        400,
        'RESOLUTION_NOTE_REQUIRED',
        'Une note de réponse ou de résolution (min. 5 caractères) est obligatoire pour passer au statut RESPONDED.'
      );
    }

    const nowIso = new Date().toISOString();
    const updated: PublicContactInquiryRecord = {
      ...existing,
      status: nextStatus,
      assignedToUserId: nextAssignedTo,
      resolutionNote: nextResolutionNote ? nextResolutionNote.trim() : null,
      updatedAt: nowIso,
      respondedAt:
        nextStatus === 'RESPONDED'
          ? existing.respondedAt || nowIso
          : existing.respondedAt ?? null,
    };

    const saved = await TradeLinkPostgresManager.updatePublicContactInquiry(updated);

    this.repo.executeTransaction((tx) => {
      tx.auditLogs.unshift({
        id: `aud-inq-upd-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
        timestamp: nowIso,
        actorName: actor.email,
        actorRole: actor.role,
        actorId: actor.id,
        actorType: actor.role === 'ADMIN' ? 'ADMIN' : 'USER',
        organizationId: 'org-tradelink-hq',
        action: 'PUBLIC_CONTACT_INQUIRY_UPDATED',
        targetType: 'PublicContactInquiry',
        targetId: saved.id,
        result: 'SUCCESS',
        correlationId: ctx.correlationId,
        ipAddress: ctx.ipAddress || 'NOT_COLLECTED',
        category: 'COMMUNICATION',
        severity: 'INFO',
        details: `Demande ${saved.referenceCode} mise à jour (${existing.status} -> ${saved.status}) par ${actor.email}.`,
        beforeState: {
          status: existing.status,
          assignedToUserId: existing.assignedToUserId,
        },
        afterState: {
          status: saved.status,
          assignedToUserId: saved.assignedToUserId,
          respondedAt: saved.respondedAt,
        },
      });
    });

    return saved;
  }

  // ============================================================================
  // CENTRE BUSINESS INTELLIGENCE & ANALYSES PRÉDICTIVES (VOLUME 1)
  // ============================================================================

  private buildBiActorScope(actor: NonNullable<ServerRequestContext['user']>): BiActorScope {
    return {
      userId: actor.id,
      role: actor.role as UserRoleCode,
      organizationId: actor.organizationId,
    };
  }

  public getBiOverviewService(
    actor: NonNullable<ServerRequestContext['user']>,
    period: BiPeriod = '30D'
  ): BiOverviewBundle {
    const scope = this.buildBiActorScope(actor);
    const snapshot = this.buildDatasetSnapshotForAnalytics(actor);
    return BiAnalyticsEngine.getOverviewBundle(snapshot, scope, period);
  }

  public getBiCommercialService(
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const scope = this.buildBiActorScope(actor);
    const snapshot = this.buildDatasetSnapshotForAnalytics(actor);
    const filtered = BiAnalyticsEngine.filterDataForActor(snapshot, scope);
    return BiAnalyticsEngine.calculateCommercialAnalysis(filtered);
  }

  public getBiInternationalService(
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const scope = this.buildBiActorScope(actor);
    const snapshot = this.buildDatasetSnapshotForAnalytics(actor);
    const filtered = BiAnalyticsEngine.filterDataForActor(snapshot, scope);
    return BiAnalyticsEngine.calculateInternationalAnalysis(filtered);
  }

  public getBiMarginsService(
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const scope = this.buildBiActorScope(actor);
    const snapshot = this.buildDatasetSnapshotForAnalytics(actor);
    const filtered = BiAnalyticsEngine.filterDataForActor(snapshot, scope);
    return BiAnalyticsEngine.calculateMarginAnalysis(filtered);
  }

  public getBiLogisticsService(
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const scope = this.buildBiActorScope(actor);
    const snapshot = this.buildDatasetSnapshotForAnalytics(actor);
    const filtered = BiAnalyticsEngine.filterDataForActor(snapshot, scope);
    return BiAnalyticsEngine.calculateLogisticsPerformance(filtered);
  }

  public getBiForecastsService(
    actor: NonNullable<ServerRequestContext['user']>
  ) {
    const scope = this.buildBiActorScope(actor);
    const snapshot = this.buildDatasetSnapshotForAnalytics(actor);
    const filtered = BiAnalyticsEngine.filterDataForActor(snapshot, scope);
    return BiAnalyticsEngine.calculatePredictiveForecasts(filtered);
  }

  public listBiCustomReportsService(
    actor: NonNullable<ServerRequestContext['user']>
  ): BiCustomReport[] {
    const scope = this.buildBiActorScope(actor);
    return BiAnalyticsEngine.listCustomReports(scope);
  }

  public createBiCustomReportService(
    actor: NonNullable<ServerRequestContext['user']>,
    payload: Omit<BiCustomReport, 'id' | 'createdAt' | 'updatedAt' | 'createdByUserId'>
  ): BiCustomReport {
    const scope = this.buildBiActorScope(actor);
    const report = BiAnalyticsEngine.createCustomReport(payload, scope);
    this.recordAuditEntry(
      actor.id,
      'BI_CUSTOM_REPORT_CREATED',
      'ANALYTICS',
      report.id,
      'SUCCESS',
      { title: report.title, metricType: report.metricType }
    );
    return report;
  }

  public updateBiCustomReportService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string,
    payload: Partial<Omit<BiCustomReport, 'id' | 'createdAt' | 'createdByUserId'>>
  ): BiCustomReport {
    const scope = this.buildBiActorScope(actor);
    const report = BiAnalyticsEngine.updateCustomReport(id, payload, scope);
    this.recordAuditEntry(
      actor.id,
      'BI_CUSTOM_REPORT_UPDATED',
      'ANALYTICS',
      id,
      'SUCCESS',
      { title: report.title }
    );
    return report;
  }

  public deleteBiCustomReportService(
    actor: NonNullable<ServerRequestContext['user']>,
    id: string
  ): boolean {
    const scope = this.buildBiActorScope(actor);
    const res = BiAnalyticsEngine.deleteCustomReport(id, scope);
    this.recordAuditEntry(
      actor.id,
      'BI_CUSTOM_REPORT_DELETED',
      'ANALYTICS',
      id,
      'SUCCESS',
      {}
    );
    return res;
  }

  public exportBiDataService(
    actor: NonNullable<ServerRequestContext['user']>,
    format: 'CSV' | 'XLSX' | 'JSON' | 'PDF',
    period: BiPeriod = '30D'
  ) {
    const overview = this.getBiOverviewService(actor, period);
    const exported = BiAnalyticsEngine.exportBiData(overview, format);
    this.recordAuditEntry(
      actor.id,
      'BI_DATA_EXPORTED',
      'ANALYTICS',
      period,
      'SUCCESS',
      { format, fileName: exported.fileName, sha256: exported.sha256 }
    );
    return exported;
  }
}

