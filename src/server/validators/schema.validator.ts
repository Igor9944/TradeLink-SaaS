// ============================================================================
// TRADELINK V6.1 — VALIDATEURS STRICTS CÔTÉ SERVEUR (CHAPITRE 9.20 & PROMPT 4)
// ============================================================================

import Decimal from 'decimal.js';
import { z } from 'zod';
import { AppError } from '../middlewares/errorAndSecurity.middleware';
import { DayCountBasis } from '../../types';

/**
 * Exécute un schéma Zod v4 via .safeParse() et lève une AppError 400 structurée.
 */
export function parseWithZod<T>(
  schema: z.ZodType<T>,
  data: unknown,
  errorCode = 'VALIDATION_ERROR'
): T {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const issueMsg = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'payload'}: ${i.message}`)
      .join('; ');
    throw new AppError(400, errorCode, issueMsg || 'Données de requête invalides.', {
      issues: parsed.error.issues,
    });
  }
  return parsed.data;
}

/**
 * Protège Express 5 contre les paramètres de requête non scalaires (?search[x]=1, ?page[]=1)
 * susceptibles de provoquer des TypeError (HTTP 500) lors des appels .trim()/.split().
 */
export function assertFlatStringQuery(query: unknown): Record<string, string | undefined> {
  if (query === undefined || query === null) {
    return {};
  }
  if (typeof query !== 'object' || Array.isArray(query)) {
    throw new AppError(
      400,
      'VALIDATION_INVALID_QUERY_PARAM',
      'Paramètres de requête invalides : un objet plat clé/chaîne est attendu.'
    );
  }
  const sanitized: Record<string, string | undefined> = {};
  for (const [key, val] of Object.entries(query as Record<string, unknown>)) {
    if (val === undefined) continue;
    if (typeof val !== 'string') {
      throw new AppError(
        400,
        'VALIDATION_INVALID_QUERY_PARAM',
        `Le paramètre de requête "${key}" doit être une chaîne scalaire (objets et tableaux imbriqués interdits).`
      );
    }
    sanitized[key] = val;
  }
  return sanitized;
}

// Schémas Zod de validation stricte côté serveur
export const OrderLineZodSchema = z.object({
  productId: z.string().trim().min(1),
  quantity: z.number().int().positive(),
}).passthrough();

export const OrderCreateZodSchema = z.object({
  shippingAddress: z.string().trim().min(5),
  lines: z.array(OrderLineZodSchema).min(1),
  idempotencyKey: z.string().trim().optional(),
}).passthrough();

export const OrderStatusUpdateZodSchema = z.object({
  status: z.string().trim().min(1),
  reason: z.string().trim().optional(),
}).passthrough();

export const OrderDisputeCreateZodSchema = z.object({
  reason: z.string().trim().min(1),
  description: z.string().trim().min(1),
}).passthrough();

export const KycDecisionZodSchema = z.object({
  decision: z.enum(['VALIDATED', 'REJECTED', 'COMPLEMENT_REQUESTED', 'REACTIVATE']),
  reason: z.string().trim().optional(),
  adminNotes: z.string().trim().optional(),
}).passthrough();

export const KycCompanyProfileZodSchema = z.object({
  companyLegalType: z.string().trim().max(100).optional(),
  registrationNumber: z.string().trim().max(150).optional(),
  representativeName: z.string().trim().max(200).optional(),
  representativeIdNumber: z.string().trim().max(150).optional(),
  representativeNationality: z.string().trim().max(100).optional(),
  businessAddress: z.string().trim().max(500).optional(),
  city: z.string().trim().max(150).optional(),
  postalCode: z.string().trim().max(40).optional(),
  phoneNumber: z.string().trim().max(40).optional(),
  legalCapital: z.number().finite().nonnegative().optional(),
  incorporationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict().refine((profile) => Object.keys(profile).length > 0, {
  message: 'Au moins un champ du profil KYC doit être fourni.',
});

export const DayCountBasisZodSchema = z.enum(['ACT/365', 'ACT/360', 'ACT/ACT']);

export const PaginationQueryZodSchema = z.object({
  page: z.string().regex(/^\d+$/).optional(),
  limit: z.string().regex(/^\d+$/).optional(),
  search: z.string().optional(),
  status: z.string().optional(),
  sortBy: z.string().optional(),
  sortOrder: z.enum(['asc', 'desc']).optional(),
}).passthrough();

const CatalogLocalizedTextZodSchema = z.object({
  fr: z.string().trim(),
  en: z.string().trim(),
  ar: z.string().trim(),
});

const CatalogCategoryTextZodSchema = z.object({
  fr: z.string().trim().min(1),
  en: z.string().trim().min(1),
  ar: z.string().trim().min(1),
  es: z.string().trim().optional().default(''),
});

const CatalogIcon3DZodSchema = z.enum([
  'delivery-van', 'scooter', 'air-freight', 'sea-freight', 'drone', 'container',
  'rail-freight', 'parcel-stack', 'pallet-load', 'fragile', 'cold-chain', 'returns',
  'warehouse', 'forklift', 'hand-truck', 'conveyor', 'mailbox', 'location-pin',
  'live-tracking', 'global-reach', 'route-map', 'scanner', 'checklist', 'weight-check',
  'courier-helmet', 'handover', 'courier-bag', 'fast-delivery', 'insured', 'support',
  'semi-truck', 'cargo-bike', 'shelving-rack', 'warehouse-robot', 'gantry-crane',
  'parcel-locker', 'secure-parcel', 'eco-delivery', 'hazardous-goods', 'temperature',
  'invoice', 'customs-stamp', 'proof-of-delivery', 'shipping-label', 'analytics',
  'scheduled-drop', 'payment', 'fuel', 'fleet-keys', 'doorstep-drop',
]);

const ProductCategoryAttributeZodSchema = z.object({
  id: z.string().trim().min(1),
  key: z.string().trim().min(1).max(80),
  label: CatalogLocalizedTextZodSchema,
  type: z.enum(['TEXT', 'NUMBER', 'SELECT', 'MULTI_SELECT', 'BOOLEAN', 'MEASUREMENT', 'RANGE', 'DATE']),
  required: z.boolean().optional(),
  options: z.array(z.string().trim().min(1)).optional(),
  unit: z.string().trim().max(24).optional(),
  dependsOn: z.object({
    attributeId: z.string().trim().min(1),
    value: z.string().trim(),
  }).optional(),
});

const ProductSpecificationZodSchema = z.object({
  key: z.string().trim().min(1).max(100),
  value: z.string().trim().max(1000),
  category: z.string().trim().max(100).optional(),
});

const ProductVariantZodSchema = z.object({
  id: z.string().trim().min(1),
  sku: z.string().trim().min(1).max(100),
  name: z.string().trim().min(1).max(160),
  attributes: z.record(z.string(), z.string()),
  priceDelta: z.string().trim().regex(/^[+-]?\d{1,12}(?:\.\d{1,4})?$/),
  stockAvailable: z.number().int().min(0),
  isDefault: z.boolean().optional(),
});

const ProductPriceTierZodSchema = z.object({
  minQuantity: z.number().int().min(1),
  maxQuantity: z.number().int().min(1).optional(),
  unitPrice: z.string().trim().regex(/^\d{1,12}(?:\.\d{1,4})?$/),
  discountPct: z.string().trim().regex(/^\d{1,3}(?:\.\d{1,4})?$/).optional(),
});

const ProductTechnicalDocumentZodSchema = z.object({
  id: z.string().trim().min(1),
  title: z.string().trim().min(1).max(160),
  fileName: z.string().trim().min(1).max(255),
  url: z.string().trim().min(1).max(2048),
  mimeType: z.string().trim().max(120).optional(),
  sha256: z.string().trim().regex(/^[a-fA-F0-9]{64}$/).optional(),
});

export const CatalogCategoryCreateZodSchema = z.object({
  code: z.string().trim().min(2).max(64),
  slug: z.string().trim().min(2).max(100).optional(),
  name: CatalogCategoryTextZodSchema,
  description: CatalogCategoryTextZodSchema,
  parentCategoryId: z.string().trim().min(1).optional(),
  icon3d: CatalogIcon3DZodSchema.optional(),
  imageUrl: z.string().trim().optional(),
  displayOrder: z.number().int().min(0).optional(),
  isActive: z.boolean().optional(),
  allowedProductTypes: z.array(z.enum(['PRODUCT', 'SERVICE'])).optional(),
  attributes: z.array(ProductCategoryAttributeZodSchema).optional(),
  seoMetadata: z.record(z.string(), z.string()).optional(),
}).strict();

export const CatalogCategoryUpdateZodSchema = CatalogCategoryCreateZodSchema.partial().extend({
  parentCategoryId: z.string().trim().min(1).nullable().optional(),
}).strict();

export const CatalogProductCreateZodSchema = z.object({
  sku: z.string().trim().min(1).max(100),
  productType: z.enum(['PRODUCT', 'SERVICE']).optional(),
  supplierId: z.string().trim().optional(),
  supplierName: z.string().trim().optional(),
  supplierCountry: z.string().trim().optional(),
  category: z.string().trim().min(1),
  categoryId: z.string().trim().optional(),
  subcategory: z.string().trim().optional(),
  subcategoryId: z.string().trim().optional(),
  name: CatalogLocalizedTextZodSchema,
  shortDescription: CatalogLocalizedTextZodSchema.optional(),
  description: CatalogLocalizedTextZodSchema,
  brand: z.string().trim().max(120).optional(),
  manufacturer: z.string().trim().max(160).optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(30).optional(),
  specifications: z.array(ProductSpecificationZodSchema).max(100).optional(),
  variants: z.array(ProductVariantZodSchema).max(100).optional(),
  priceTiers: z.array(ProductPriceTierZodSchema).max(50).optional(),
  technicalDocuments: z.array(ProductTechnicalDocumentZodSchema).max(50).optional(),
  attributes: z.record(z.string(), z.union([
    z.string().max(1000),
    z.number().finite(),
    z.boolean(),
    z.array(z.string().max(120)).max(100),
  ])).optional(),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).optional(),
  unitPrice: z.string().trim().regex(/^\d{1,12}(?:\.\d{1,4})?$/),
  currency: z.string().trim().length(3),
  taxRate: z.string().trim().regex(/^\d{1,3}(?:\.\d{1,4})?$/).optional(),
  unit: z.string().trim().min(1).max(40),
  stockAvailable: z.number().int().min(0),
  minStockAlert: z.number().int().min(0).optional(),
  minOrderQuantity: z.number().int().min(1).optional(),
  icon3d: CatalogIcon3DZodSchema.optional(),
  photos: z.array(z.string().trim().min(1)).max(20).optional(),
  gallery: z.array(z.string().trim().min(1)).max(20).optional(),
  originCountry: z.string().trim().min(1).max(80),
  incoterm: z.string().trim().min(1).max(30),
  leadTimeDays: z.number().int().min(0),
  originalLanguage: z.enum(['fr', 'en', 'ar', 'es']).optional(),
  expiresAt: z.string().datetime().optional(),
}).strict();

export const CatalogProductUpdateZodSchema = CatalogProductCreateZodSchema.partial().strict();

export const CatalogModerationZodSchema = z.object({
  action: z.enum(['APPROVE', 'REJECT', 'REQUEST_CHANGES']),
  reason: z.string().trim().max(2000).optional(),
}).strict();

export const CatalogProductSearchQueryZodSchema = z.object({
  search: z.string().trim().max(200).optional(),
  categoryId: z.string().trim().max(128).optional(),
  category: z.string().trim().max(128).optional(),
  subcategoryId: z.string().trim().max(128).optional(),
  subcategory: z.string().trim().max(128).optional(),
  originCountry: z.string().trim().max(80).optional(),
  country: z.string().trim().max(80).optional(),
  minPrice: z.string().trim().regex(/^\d{1,12}(?:\.\d{1,4})?$/).optional(),
  maxPrice: z.string().trim().regex(/^\d{1,12}(?:\.\d{1,4})?$/).optional(),
  currency: z.string().trim().length(3).optional(),
  inStockOnly: z.enum(['true', 'false']).optional(),
  maxMoq: z.string().regex(/^\d+$/).optional(),
  incoterm: z.string().trim().max(30).optional(),
  supplierId: z.string().trim().max(128).optional(),
  productType: z.enum(['PRODUCT', 'SERVICE']).optional(),
  visibility: z.enum(['PUBLIC', 'PRIVATE']).optional(),
  status: z.enum(['DRAFT', 'INCOMPLETE', 'PENDING_REVIEW', 'PUBLISHED', 'REJECTED', 'ARCHIVED', 'SUSPENDED', 'EXPIRED']).optional(),
  sortBy: z.enum(['RELEVANCE', 'PRICE_ASC', 'PRICE_DESC', 'NEWEST', 'NAME_ASC', 'AVAILABILITY_DESC']).optional(),
  createdFrom: z.string().datetime({ offset: true }).optional(),
  createdTo: z.string().datetime({ offset: true }).optional(),
  updatedFrom: z.string().datetime({ offset: true }).optional(),
  updatedTo: z.string().datetime({ offset: true }).optional(),
}).passthrough();

export const SupplierStorefrontUpdateZodSchema = z.object({
  city: z.string().trim().max(150).optional(),
  sector: z.string().trim().max(150).optional(),
  website: z.string().trim().max(255).optional(),
  headline: CatalogLocalizedTextZodSchema.optional(),
  description: CatalogLocalizedTextZodSchema.optional(),
  certifications: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  defaultIncoterms: z.array(z.string().trim().min(1).max(20)).max(15).optional(),
  paymentTerms: z.string().trim().max(200).optional(),
  minOrderAmount: z.string().trim().max(80).optional(),
  leadTimeRangeDays: z.string().trim().max(60).optional(),
  languages: z.array(z.string().trim().min(2).max(10)).max(10).optional(),
}).strict();

// Auth & Identity Zod Schemas
export const AuthRegisterZodSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  companyName: z.string().trim().optional(),
  fullName: z.string().trim().optional(),
  firstName: z.string().trim().optional(),
  lastName: z.string().trim().optional(),
  taxId: z.string().trim().optional(),
  country: z.string().trim().optional(),
  phone: z.string().trim().optional(),
  businessAddress: z.string().trim().optional(),
  city: z.string().trim().optional(),
  postalCode: z.string().trim().optional(),
  sector: z.string().trim().optional(),
  website: z.string().trim().optional(),
  commercialDescription: z.string().trim().optional(),
  requestedRole: z.string().trim().optional(),
  accountProfileType: z.enum(['B2B', 'INDIVIDUAL']).optional(),
  transportLicenseNumber: z.string().trim().max(120).optional(),
  fleetSize: z.union([z.number().int().min(1), z.string().regex(/^\d+$/)]).optional(),
  serviceZones: z.array(z.string().trim().min(1).max(80)).max(25).optional(),
  vehicleTypes: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  termsAccepted: z.boolean().optional(),
  privacyAccepted: z.boolean().optional(),
}).passthrough();

export const AuthLoginZodSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  mfaCode: z.string().trim().optional(),
  deviceName: z.string().trim().optional(),
  userAgent: z.string().trim().optional(),
  companyName: z.string().trim().optional(),
}).passthrough();

export const AuthVerifyOtpZodSchema = z.object({
  email: z.string().trim().email(),
  code: z.string().trim().min(1),
}).passthrough();

export const AuthVerifyPhoneZodSchema = z.object({
  phone: z.string().trim().min(1),
  code: z.string().trim().min(1),
}).passthrough();

export const AuthMfaVerifyZodSchema = z.object({
  code: z.string().trim().min(1),
}).passthrough();

export const AuthRefreshZodSchema = z.object({
  refreshToken: z.string().trim().min(1),
}).passthrough();

export const AuthForgotPasswordZodSchema = z.object({
  email: z.string().trim().email(),
}).passthrough();

export const AuthResetPasswordZodSchema = z.object({
  token: z.string().trim().min(1),
  newPassword: z.string().min(1),
}).passthrough();

export const AuthChangePasswordZodSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(12),
}).passthrough();

export const AuthRequestEmailChangeZodSchema = z.object({
  currentPassword: z.string().min(1),
  newEmail: z.string().trim().email(),
}).passthrough();

export const AuthVerifyEmailChangeZodSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/),
}).passthrough();

export const AdminSuspendUserZodSchema = z.object({
  reason: z.string().trim().optional(),
}).passthrough();

// Cart, Quotes, Invoices, Payments & Webhooks Zod Schemas
export const CartValidateZodSchema = z.object({
  items: z.array(
    z.object({
      productId: z.string().trim().min(1),
      quantity: z.number().int().positive(),
    }).passthrough()
  ),
  currency: z.string().trim().optional(),
  vatRatePct: z.union([z.string(), z.number()]).optional(),
  shippingFlatRate: z.union([z.string(), z.number()]).optional(),
  persist: z.boolean().optional(),
}).passthrough();

export const QuoteCreateZodSchema = z.object({
  supplierId: z.string().trim().min(1),
  supplierName: z.string().trim().optional(),
  clientId: z.string().trim().optional(),
  clientName: z.string().trim().optional(),
  currency: z.string().trim().optional(),
  validityDays: z.number().int().positive().optional(),
  incoterm: z.string().trim().optional(),
  paymentTerms: z.string().trim().optional(),
  specialInstructions: z.string().optional(),
  lines: z.array(
    z.object({
      productId: z.string().optional(),
      description: z.string().trim().min(1),
      quantity: z.number().int().positive(),
      targetPrice: z.union([z.string(), z.number()]).optional(),
    }).passthrough()
  ).min(1),
}).passthrough();

export const InvoiceGenerateZodSchema = z.object({
  orderId: z.string().trim().min(1),
  dueInDays: z.number().int().positive().optional(),
  jurisdiction: z.string().trim().optional(),
}).passthrough();

export const StripeCheckoutSessionZodSchema = z.object({
  orderId: z.string().trim().min(1),
  invoiceId: z.string().trim().min(1),
}).passthrough();

export const StripeWebhookZodSchema = z.object({
  id: z.string().trim().min(1),
  type: z.string().trim().min(1),
  created: z.number().optional(),
  data: z.object({
    object: z.record(z.string(), z.unknown()),
  }),
}).passthrough();

export const PaymentInitiateZodSchema = z.object({
  orderId: z.string().trim().min(1),
  invoiceId: z.string().trim().optional(),
  provider: z.enum(['STRIPE', 'KONNECT', 'FLOUCI', 'CMI', 'WIRE_TRANSFER', 'LETTER_OF_CREDIT']),
  customerEmail: z.string().trim().email().optional(),
  currency: z.string().trim().optional(),
}).passthrough();

// KYC Upload & Profile
export const KycUploadDocumentZodSchema = z.object({
  docType: z.string().trim().min(1),
  fileName: z.string().trim().min(1),
  fileSizeBytes: z.number().nonnegative().optional(),
  mimeType: z.string().trim().optional(),
}).passthrough();

// Logistics Zod Schemas
export const LogisticsIncidentCreateZodSchema = z.object({
  shipmentId: z.string().trim().min(1),
  title: z.string().trim().min(1),
  description: z.string().trim().min(1),
  severity: z.string().trim().min(1),
  category: z.enum([
    'COLD_CHAIN_BREACH',
    'VEHICLE_BREAKDOWN',
    'ACCIDENT',
    'CUSTOMS_DELAY',
    'DAMAGED_CARGO',
    'CLIENT_ABSENT',
    'ACCESS_RESTRICTED',
    'WEATHER_HAZARD',
    'OTHER',
  ]).optional(),
  evidencePhotos: z.array(z.string()).optional(),
});

export const ProofOfDeliveryCreateZodSchema = z.object({
  recipientFullName: z.string().trim().min(3),
  recipientIdNumber: z.string().trim().optional(),
  recipientRoleOrTitle: z.string().trim().optional(),
  signedAt: z.string().trim().optional(),
  digitalSignatureSvg: z.string().min(10),
  proofPhotoUri: z.string().optional(),
  deliveryNotes: z.string().optional(),
});

// Stocks Zod Schemas
export const StockMovementLegacyZodSchema = z.object({
  productId: z.string().trim().min(1),
  movementType: z.enum([
    'IN_PURCHASE',
    'OUT_SALE',
    'RESERVATION',
    'RELEASE_RESERVATION',
    'INVENTORY_ADJUSTMENT',
    'INBOUND_RECEIPT',
    'OUTBOUND_SHIPMENT',
    'ORDER_RESERVATION',
    'RESERVATION_RELEASE',
    'SCRAP_OR_LOSS',
    'CUSTOMER_RETURN',
  ]),
  quantity: z.number().positive(),
  reason: z.string().trim().min(1),
  referenceDocument: z.string().optional(),
}).passthrough();

const StockMovementTypeZodSchema = z.enum([
  'INBOUND_RECEIPT',
  'OUTBOUND_SHIPMENT',
  'ORDER_RESERVATION',
  'RESERVATION_RELEASE',
  'INVENTORY_ADJUSTMENT',
  'SCRAP_OR_LOSS',
  'CUSTOMER_RETURN',
]);

export const StockInboundZodSchema = z.object({
  productId: z.string().trim().min(1).max(128),
  quantity: z.number().int().positive(),
  reason: z.string().trim().min(1).max(2000),
  referenceDocument: z.string().trim().max(256).optional(),
  batchNumber: z.string().trim().max(256).optional(),
}).strict();

export const StockAdjustmentZodSchema = z.object({
  productId: z.string().trim().min(1).max(128),
  newStockAvailable: z.number().int().min(0).optional(),
  deltaAvailable: z.number().int().refine((value) => value !== 0, 'Adjustment must not be zero').optional(),
  reason: z.string().trim().min(1).max(2000),
  movementType: StockMovementTypeZodSchema.optional(),
  referenceDocument: z.string().trim().max(256).optional(),
  batchNumber: z.string().trim().max(256).optional(),
}).strict().refine(
  (payload) => (payload.newStockAvailable === undefined) !== (payload.deltaAvailable === undefined),
  'Exactly one stock adjustment value is required'
);

// Translation, Support, Accounting, AI Zod Schemas
export const TranslationDetectZodSchema = z.object({
  text: z
    .string()
    .min(1, 'Le texte ne peut pas être vide.')
    .max(10000, 'Le texte pour la détection ne peut pas dépasser 10 000 caractères.'),
}).passthrough();

export const TranslationTextZodSchema = z.object({
  text: z
    .string()
    .min(1, 'Le texte ne peut pas être vide.')
    .max(50000, 'Le texte ne peut pas dépasser 50 000 caractères.'),
  sourceLang: z.enum(['fr', 'en', 'ar', 'es']).optional(),
  targetLang: z.enum(['fr', 'en', 'ar', 'es']),
  domain: z.string().optional(),
  preserveTerms: z.array(z.string()).optional(),
  bypassCache: z.boolean().optional(),
}).passthrough();

export const SupportTicketCreateZodSchema = z.object({
  subject: z.string().trim().min(1),
  description: z.string().trim().min(1),
  category: z.string().trim().optional(),
  priority: z.string().trim().optional(),
}).passthrough();

export const CopilotChatZodSchema = z.object({
  message: z.string().trim().min(1),
  locale: z.string().trim().optional(),
}).passthrough();

export interface PaginationAndFilterParams {
  page: number;
  limit: number;
  search: string;
  status?: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
}

export function validatePaginationAndFilters(
  rawQuery: Record<string, unknown>
): PaginationAndFilterParams {
  const query = assertFlatStringQuery(rawQuery);
  const rawPage = parseInt(query.page ?? '1', 10);
  const rawLimit = parseInt(query.limit ?? '20', 10);

  if (Number.isNaN(rawPage) || rawPage < 1) {
    throw new AppError(400, 'VALIDATION_INVALID_PAGE', 'Le numéro de page doit être >= 1.');
  }
  if (Number.isNaN(rawLimit) || rawLimit < 1 || rawLimit > 100) {
    throw new AppError(
      400,
      'VALIDATION_INVALID_LIMIT',
      'La limite de pagination doit être comprise entre 1 et 100.'
    );
  }

  const parsedQuery = PaginationQueryZodSchema.safeParse({
    ...query,
    sortOrder: query.sortOrder === 'asc' || query.sortOrder === 'desc' ? query.sortOrder : undefined,
  });
  if (!parsedQuery.success) {
    throw new AppError(
      400,
      'VALIDATION_INVALID_QUERY_PARAM',
      parsedQuery.error.issues.map((i) => i.message).join('; ')
    );
  }

  return {
    page: rawPage,
    limit: rawLimit,
    search: (query.search ?? '').trim(),
    status: query.status?.trim(),
    sortBy: query.sortBy ?? 'createdAt',
    sortOrder: query.sortOrder === 'asc' ? 'asc' : 'desc',
  };
}

export function validatePositiveDecimal(value: unknown, fieldName: string): Decimal {
  if (typeof value !== 'string' && typeof value !== 'number') {
    throw new AppError(
      400,
      'VALIDATION_DECIMAL_REQUIRED',
      `Le champ financier "${fieldName}" doit être un montant valide.`
    );
  }
  try {
    const dec = new Decimal(String(value));
    if (dec.isNaN() || !dec.isFinite() || dec.isNegative()) {
      throw new Error('Negative or NaN');
    }
    return dec;
  } catch {
    throw new AppError(
      400,
      'VALIDATION_INVALID_DECIMAL',
      `Le champ "${fieldName}" doit être un nombre décimal positif ou nul.`
    );
  }
}

export function validateOrderCreatePayload(body: Record<string, any>): {
  shippingAddress: string;
  lines: { productId: string; quantity: number }[];
} {
  const shippingAddress = String(body?.shippingAddress ?? '').trim();
  if (shippingAddress.length < 5) {
    throw new AppError(
      400,
      'VALIDATION_SHIPPING_ADDRESS',
      'L’adresse de livraison est obligatoire (minimum 5 caractères).'
    );
  }
  if (!Array.isArray(body?.lines) || body.lines.length === 0) {
    throw new AppError(
      400,
      'VALIDATION_ORDER_LINES_EMPTY',
      'Une commande doit comporter au moins une ligne de produit.'
    );
  }
  const parsed = OrderCreateZodSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    if (firstIssue?.path?.[0] === 'lines') {
      const idx = typeof firstIssue.path[1] === 'number' ? firstIssue.path[1] : 0;
      throw new AppError(
        400,
        'VALIDATION_INVALID_ORDER_LINE',
        `Ligne de commande #${idx + 1} invalide : productId et quantité entière > 0 requis.`
      );
    }
    throw new AppError(
      400,
      'VALIDATION_ORDER_PAYLOAD',
      parsed.error.issues.map((i) => i.message).join('; ')
    );
  }

  return {
    shippingAddress: parsed.data.shippingAddress,
    lines: parsed.data.lines.map((l) => ({
      productId: l.productId,
      quantity: l.quantity,
    })),
  };
}

export function validateKycDecisionPayload(body: Record<string, any>): {
  decision: 'VALIDATED' | 'REJECTED' | 'COMPLEMENT_REQUESTED' | 'REACTIVATE';
  reason?: string;
} {
  const parsed = KycDecisionZodSchema.safeParse(body);
  if (!parsed.success) {
    throw new AppError(
      400,
      'VALIDATION_INVALID_KYC_DECISION',
      'La décision KYC doit être VALIDATED, REJECTED, COMPLEMENT_REQUESTED ou REACTIVATE.'
    );
  }
  const { decision } = parsed.data;
  const reason = typeof parsed.data.reason === 'string' ? parsed.data.reason.trim() : '';
  if ((decision === 'REJECTED' || decision === 'COMPLEMENT_REQUESTED') && reason.length < 5) {
    throw new AppError(
      400,
      'VALIDATION_KYC_REJECTION_REASON_REQUIRED',
      'Chapitre 6.3 : Tout rejet ou demande de complément KYC doit obligatoirement comporter un motif explicite (min. 5 caractères).'
    );
  }
  return { decision, reason: reason || undefined };
}

export function validateCalculationPayload(body: Record<string, any>): {
  principalStr: string;
  annualRatePctStr: string;
  startDateStr: string;
  endDateStr: string;
  basis: DayCountBasis;
} {
  const principal = validatePositiveDecimal(body.principal, 'principal');
  const rate = validatePositiveDecimal(body.annualRatePct, 'annualRatePct');
  const startDateStr = String(body.startDate ?? '').trim();
  const endDateStr = String(body.endDate ?? '').trim();
  const start = new Date(startDateStr);
  const end = new Date(endDateStr);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    throw new AppError(
      400,
      'VALIDATION_INVALID_DATE_RANGE',
      'Les dates de début et de fin sont invalides ou la date de fin est antérieure à la date de début.'
    );
  }

  const basisParsed = DayCountBasisZodSchema.safeParse(body?.basis ?? 'ACT/365');
  if (!basisParsed.success) {
    throw new AppError(
      400,
      'VALIDATION_INVALID_DAY_COUNT_BASIS',
      'La convention de calcul doit être ACT/365, ACT/360 ou ACT/ACT.'
    );
  }
  const basis = basisParsed.data as DayCountBasis;

  return {
    principalStr: principal.toFixed(4),
    annualRatePctStr: rate.toFixed(4),
    startDateStr,
    endDateStr,
    basis,
  };
}

// (TranslationTextZodSchema et TranslationDetectZodSchema sont déclarés plus haut — V6.2 : validations renforcées sur les schemas existants)

// ============================================================================
// MODULE 001 — SCHÉMAS ZOD SITE PUBLIC, CMS INSTITUTIONNEL & CONTACT
// ============================================================================

export const OfficialLocaleZodSchema = z.enum(['fr', 'en', 'ar']);

export const LocalizedTextZodSchema = z.object({
  fr: z.string().trim().min(1, 'Version française requise.').max(4000),
  en: z.string().trim().min(1, 'Version anglaise requise.').max(4000),
  ar: z.string().trim().min(1, 'Version arabe requise.').max(4000),
});

const safeRelativeHrefSchema = z
  .string()
  .trim()
  .max(300)
  .refine(
    (val) => val.startsWith('/') && !val.startsWith('//'),
    'Le lien CTA doit être un chemin interne sécurisé commençant par /.'
  );

export const InstitutionalSectionZodSchema = z.object({
  id: z.string().trim().min(2).max(120),
  kind: z.enum([
    'SERVICE',
    'STEP',
    'METRIC',
    'FAQ_ITEM',
    'ARTICLE',
    'OFFICE',
    'POLICY',
    'HIGHLIGHT',
  ]),
  order: z.number().int().min(1).max(100),
  heading: LocalizedTextZodSchema,
  body: LocalizedTextZodSchema,
  meta: LocalizedTextZodSchema.optional(),
  badge: LocalizedTextZodSchema.optional(),
  icon: z.string().trim().min(1).max(60).optional(),
  image: z.string().trim().min(1).max(300).optional(),
  ctaLabel: LocalizedTextZodSchema.optional(),
  ctaHref: safeRelativeHrefSchema.optional(),
});

export const PublicEditorialPageUpdateZodSchema = z.object({
  title: LocalizedTextZodSchema,
  subtitle: LocalizedTextZodSchema,
  badge: LocalizedTextZodSchema,
  seoTitle: LocalizedTextZodSchema,
  seoDescription: LocalizedTextZodSchema,
  sections: z.array(InstitutionalSectionZodSchema).max(30),
  primaryCtaLabel: LocalizedTextZodSchema.nullable().optional(),
  primaryCtaHref: safeRelativeHrefSchema.nullable().optional(),
  secondaryCtaLabel: LocalizedTextZodSchema.nullable().optional(),
  secondaryCtaHref: safeRelativeHrefSchema.nullable().optional(),
});

export const PublicContactSubjectZodSchema = z.enum([
  'GENERAL',
  'COMMERCIAL',
  'LOGISTICS',
  'PARTNERSHIP',
  'COMPLIANCE',
]);

export const PublicContactStatusZodSchema = z.enum([
  'NEW',
  'IN_REVIEW',
  'RESPONDED',
  'ARCHIVED',
]);

export const PublicContactInquiryCreateZodSchema = z.object({
  fullName: z.string().trim().min(2, 'Nom complet requis (min. 2 caractères).').max(140),
  companyName: z.string().trim().min(2, 'Raison sociale requise (min. 2 caractères).').max(180),
  registrationNumber: z.string().trim().min(2, 'Identifiant légal requis (RC/ICE/SIREN).').max(80),
  email: z.string().trim().email('Adresse email professionnelle invalide.').max(180),
  phone: z.string().trim().min(6, 'Numéro de téléphone professionnel requis.').max(40),
  locale: OfficialLocaleZodSchema.default('fr'),
  subject: PublicContactSubjectZodSchema.default('GENERAL'),
  message: z.string().trim().min(15, 'Le message doit comporter au moins 15 caractères.').max(4000),
});

export const PublicContactInquiryUpdateZodSchema = z.object({
  status: PublicContactStatusZodSchema.optional(),
  assignedToUserId: z.string().trim().min(2).max(120).nullable().optional(),
  resolutionNote: z.string().trim().max(2000).nullable().optional(),
  claimSelf: z.boolean().optional(),
});

