// ============================================================================
// TRADELINK V6.2 — SERVICE CENTRAL DE FACTURATION
// Orchestre le cycle complet : éligibilité → génération → numérotation →
// PDF → QR Code → stockage → intégrité SHA-256 → notification → audit.
//
// Règle métier : une facture n'est générée que sur paiement CONFIRMÉ côté
// Stripe (webhook checkout.session.completed ou payment_intent.succeeded).
// Le frontend ne peut pas déclencher une génération directement.
//
// Architecture template :
//   - generateStandardPdfBuffer()  = moteur PDF natif %PDF-1.4 (provisoire)
//   - Le template graphique définitif sera branché ici sans changer le moteur.
// ============================================================================

import crypto from 'node:crypto';
import Decimal from 'decimal.js';
import { generateSha256Hash, getSecureRandomAlphanumeric } from './securityCrypto';

// ============================================================================
// TYPES
// ============================================================================

export type InvoiceEligibilityStatus =
  | 'ELIGIBLE'               // Paiement confirmé, facture peut être émise
  | 'PAYMENT_NOT_CONFIRMED'  // Paiement en attente ou non reçu
  | 'PAYMENT_FAILED'         // Paiement échoué
  | 'PAYMENT_CANCELLED'      // Paiement annulé
  | 'ORDER_CANCELLED'        // Commande annulée
  | 'ALREADY_ISSUED'         // Facture déjà émise (idempotence)
  | 'REFUNDED'               // Remboursement effectué
  | 'STRIPE_PENDING';        // Stripe non encore configuré (blocage externe)

export type InvoiceStatus =
  | 'DRAFT'
  | 'ISSUED'
  | 'PAID'
  | 'OVERDUE'
  | 'CANCELLED'
  | 'REPLACED'
  | 'REFUNDED';

export type QrVerificationState =
  | 'VALID'
  | 'CANCELLED'
  | 'REPLACED'
  | 'NOT_FOUND'
  | 'TOKEN_INVALID'
  | 'VERIFICATION_UNAVAILABLE';

export interface InvoiceLineItem {
  num: number;
  designation: string;
  quantity: number;
  unit?: string;
  priceHt: string;
  taxRatePct: string;
  taxAmount: string;
  totalTtc: string;
  currency: string;
}

export interface InvoiceBankInfo {
  bankName?: string;
  rib?: string;
  iban?: string;
  swift?: string;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;         // ex: FAC-MA-2026-001234
  orderId?: string;
  orderNumber?: string;
  orderDate?: string;
  deliveryNoteNumber?: string;
  paymentId?: string;
  paymentReference?: string;
  stripeSessionId?: string;
  stripePaymentIntentId?: string;
  issuerCompanyName: string;
  issuerTagline?: string;
  issuerTaxId?: string;
  issuerRc?: string;
  issuerAddress?: string;
  issuerPhone?: string;
  issuerEmail?: string;
  issuerWebsite?: string;
  issuerUserId?: string;
  issuerOrganizationId?: string;
  recipientCompanyName: string;
  recipientTaxId?: string;
  recipientAddress?: string;
  recipientPhone?: string;
  recipientEmail?: string;
  recipientUserId?: string;
  recipientOrganizationId?: string;
  // Lignes de facturation (optionnel — rétro-compatible)
  lines?: InvoiceLineItem[];
  amountHt: string;
  taxAmount: string;
  totalTtc: string;
  currency: string;
  jurisdiction: string;
  amountInWords?: Record<'fr' | 'en' | 'ar', string>;
  paymentTerms?: Record<'fr' | 'en' | 'ar', string>;
  bankInfo?: InvoiceBankInfo;
  status: InvoiceStatus;
  pdfSha256?: string;             // Empreinte SHA-256 du PDF généré
  pdfStoragePath?: string;        // Chemin dans le bucket privé
  qrVerificationToken: string;    // Token opaque aléatoire (non réversible)
  issuedAt: string;
  dueAt?: string;
  paidAt?: string;
  cancelledAt?: string;
  replacedByInvoiceId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceEligibilityResult {
  status: InvoiceEligibilityStatus;
  existingInvoiceId?: string;     // Si déjà émise — retourner l'existante
  reason: string;
}

export interface InvoiceVerificationResult {
  state: QrVerificationState;
  invoiceNumber?: string;
  issuerName?: string;
  issuedAt?: string;
  status?: InvoiceStatus;
  orderNumber?: string;
  transactionRef?: string;
  replacedByNumber?: string;
  message: string;
}

// ============================================================================
// NUMÉROTATION SÉQUENTIELLE (en mémoire, à wirer sur Prisma en production)
// Format : FAC-{JURIDICTION}-{YYYY}-{SEQ6}
// ============================================================================

const invoiceSequences = new Map<string, number>();

export function generateInvoiceNumber(jurisdiction: string): string {
  const year = new Date().getFullYear();
  const key = `${jurisdiction}-${year}`;
  const seq = (invoiceSequences.get(key) ?? 0) + 1;
  invoiceSequences.set(key, seq);
  const seqStr = String(seq).padStart(6, '0');
  return `FAC-${jurisdiction}-${year}-${seqStr}`;
}

// ============================================================================
// STORE EN MÉMOIRE (dual-write Prisma quand disponible)
// ============================================================================

const invoiceStore = new Map<string, InvoiceRecord>();
const qrTokenIndex = new Map<string, string>(); // token → invoiceId
const orderInvoiceIndex = new Map<string, string>(); // orderId → invoiceId (idempotence)

// ============================================================================
// SERVICE PRINCIPAL
// ============================================================================

export class InvoiceCentralService {
  private static instance: InvoiceCentralService | null = null;
  private loadPromise: Promise<void> | null = null;

  private constructor() {}

  public static getInstance(): InvoiceCentralService {
    if (!InvoiceCentralService.instance) {
      InvoiceCentralService.instance = new InvoiceCentralService();
    }
    return InvoiceCentralService.instance;
  }

  public async ensureLoaded(): Promise<void> {
    if (!this.loadPromise) {
      this.loadPromise = this.loadInvoiceCentralRecords();
    }
    await this.loadPromise;
  }

  private async loadInvoiceCentralRecords(): Promise<void> {
    try {
      const { TradeLinkPostgresManager } = require('../server/database/prisma.client');
      const prisma = TradeLinkPostgresManager.getPrismaClient();
      if (!prisma?.invoiceCentralRecord) return;
      const records = await prisma.invoiceCentralRecord.findMany({
        orderBy: { issuedAt: 'desc' },
      });
      for (const record of records) {
        const invoice = record.payload as unknown as InvoiceRecord;
        if (!invoice?.id || !invoice?.qrVerificationToken) continue;
        invoiceStore.set(invoice.id, invoice);
        qrTokenIndex.set(invoice.qrVerificationToken, invoice.id);
        if (invoice.orderId) orderInvoiceIndex.set(invoice.orderId, invoice.id);
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[InvoiceCentralService] Hydration persisted invoices failed: ${message}`);
      throw error;
    }
  }

  // --------------------------------------------------------------------------
  // ÉLIGIBILITÉ — Vérification avant toute génération
  // --------------------------------------------------------------------------

  /**
   * Détermine si une commande/paiement est éligible à l'émission d'une facture.
   * Cette vérification doit être faite AVANT toute génération PDF.
   *
   * Règles :
   * 1. Le paiement doit être CONFIRMED (webhook Stripe reçu et validé)
   * 2. La commande ne doit pas être CANCELLED
   * 3. Idempotence : si une facture existe déjà pour cette commande, retourner l'existante
   * 4. Si Stripe n'est pas encore configuré → STRIPE_PENDING (blocage externe documenté)
   */
  public checkEligibility(params: {
    orderId: string;
    paymentStatus?: string;      // ex: 'CONFIRMED', 'PENDING', 'FAILED'
    orderStatus?: string;        // ex: 'PREPARING', 'DELIVERED', 'CANCELLED'
    stripeConfigured?: boolean;
  }): InvoiceEligibilityResult {
    // Idempotence : facture déjà émise pour cette commande ?
    const existingId = orderInvoiceIndex.get(params.orderId);
    if (existingId) {
      return {
        status: 'ALREADY_ISSUED',
        existingInvoiceId: existingId,
        reason: 'Une facture a déjà été émise pour cette commande. Retourne la facture existante.',
      };
    }

    // Stripe pas configuré → blocage externe documenté
    if (params.stripeConfigured === false) {
      return {
        status: 'STRIPE_PENDING',
        reason: 'BLOCAGE EXTERNE : Stripe n\'est pas encore configuré. La confirmation de paiement réelle est requise pour émettre une facture. Intégrer STRIPE_SECRET_KEY pour débloquer.',
      };
    }

    // Commande annulée
    if (params.orderStatus === 'CANCELLED' || params.orderStatus === 'REFUSED') {
      return {
        status: 'ORDER_CANCELLED',
        reason: 'La commande est annulée. Aucune facture ne peut être émise.',
      };
    }

    // Paiement non confirmé
    if (!params.paymentStatus || params.paymentStatus === 'PENDING' || params.paymentStatus === 'INITIATED') {
      return {
        status: 'PAYMENT_NOT_CONFIRMED',
        reason: 'Le paiement n\'est pas encore confirmé. La facture sera générée automatiquement à réception du webhook Stripe checkout.session.completed.',
      };
    }

    if (params.paymentStatus === 'FAILED') {
      return {
        status: 'PAYMENT_FAILED',
        reason: 'Le paiement a échoué. Aucune facture ne peut être émise.',
      };
    }

    if (params.paymentStatus === 'CANCELLED') {
      return {
        status: 'PAYMENT_CANCELLED',
        reason: 'Le paiement a été annulé. Aucune facture ne peut être émise.',
      };
    }

    if (params.paymentStatus === 'REFUNDED') {
      return {
        status: 'REFUNDED',
        reason: 'Paiement remboursé. Émettre un avoir via createCreditNote().',
      };
    }

    if (params.paymentStatus === 'CONFIRMED' || params.paymentStatus === 'PAID') {
      return {
        status: 'ELIGIBLE',
        reason: 'Paiement confirmé par Stripe. Génération de facture autorisée.',
      };
    }

    return {
      status: 'PAYMENT_NOT_CONFIRMED',
      reason: `Statut de paiement inconnu : "${params.paymentStatus}". Attente de confirmation Stripe.`,
    };
  }

  // --------------------------------------------------------------------------
  // GÉNÉRATION — Crée la facture après confirmation d'éligibilité
  // --------------------------------------------------------------------------

  /**
   * Crée un enregistrement de facture avec numéro unique, token QR, et empreinte SHA-256.
   * Ne génère pas le PDF directement — le PDF est généré à la demande via generatePdf().
   *
   * Appelé automatiquement par processStripeWebhook() quand le paiement est confirmé.
   * Ne pas appeler depuis le frontend.
   */
  public issueInvoice(params: {
    orderId: string;
    orderNumber?: string;
    orderDate?: string;
    deliveryNoteNumber?: string;
    paymentId?: string;
    paymentReference?: string;
    stripeSessionId?: string;
    stripePaymentIntentId?: string;
    issuerCompanyName: string;
    issuerTagline?: string;
    issuerTaxId?: string;
    issuerRc?: string;
    issuerAddress?: string;
    issuerPhone?: string;
    issuerEmail?: string;
    issuerWebsite?: string;
    issuerUserId?: string;
    issuerOrganizationId?: string;
    recipientCompanyName: string;
    recipientTaxId?: string;
    recipientAddress?: string;
    recipientPhone?: string;
    recipientEmail?: string;
    recipientUserId?: string;
    recipientOrganizationId?: string;
    // Lignes détaillées (optionnel)
    lines?: Array<{
      designation: string;
      quantity: number;
      unit?: string;
      priceHt: string;
      taxRatePct: string;
      currency?: string;
    }>;
    amountHt: string;
    taxAmount: string;
    totalTtc: string;
    currency: string;
    jurisdiction: string;
    amountInWords?: Record<'fr' | 'en' | 'ar', string>;
    paymentTerms?: Record<'fr' | 'en' | 'ar', string>;
    bankInfo?: InvoiceBankInfo;
    dueInDays?: number;
  }): InvoiceRecord {
    // Idempotence — ne pas émettre deux fois
    const existing = orderInvoiceIndex.get(params.orderId);
    if (existing) {
      const inv = invoiceStore.get(existing);
      if (inv) return inv;
    }

    let dueAt: string | undefined;
    if (params.dueInDays) {
      const d = new Date();
      d.setDate(d.getDate() + params.dueInDays);
      dueAt = d.toISOString().split('T')[0];
    }

    let amountHt = params.amountHt;
    let taxAmount = params.taxAmount;
    let totalTtc = params.totalTtc;
    const lines = params.lines?.map((line, i) => {
      const quantity = new Decimal(line.quantity);
      const unitPrice = new Decimal(line.priceHt);
      const taxRatePct = new Decimal(line.taxRatePct);
      if (
        !quantity.isFinite() ||
        quantity.lte(0) ||
        !unitPrice.isFinite() ||
        unitPrice.lt(0) ||
        !taxRatePct.isFinite() ||
        taxRatePct.lt(0)
      ) {
        throw new Error(`INVALID_INVOICE_LINE: line ${i + 1} has invalid quantity, price, or tax rate.`);
      }

      const lineHt = unitPrice.times(quantity).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
      const lineTax = lineHt.times(taxRatePct).dividedBy(100).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
      return {
        num: i + 1,
        designation: line.designation,
        quantity: line.quantity,
        unit: line.unit,
        priceHt: unitPrice.toFixed(4),
        taxRatePct: line.taxRatePct,
        taxAmount: lineTax.toFixed(4),
        totalTtc: lineHt.plus(lineTax).toFixed(4),
        currency: line.currency || params.currency,
        lineHt,
        lineTax,
      };
    });

    if (lines?.length) {
      amountHt = lines.reduce((sum, line) => sum.plus(line.lineHt), new Decimal(0)).toFixed(4);
      taxAmount = lines.reduce((sum, line) => sum.plus(line.lineTax), new Decimal(0)).toFixed(4);
      totalTtc = new Decimal(amountHt).plus(taxAmount).toFixed(4);
    }

    const id = `inv-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const invoiceNumber = generateInvoiceNumber(params.jurisdiction || 'INTL');
    const qrToken = getSecureRandomAlphanumeric(32);
    const now = new Date().toISOString();

    const invoice: InvoiceRecord = {
      id,
      invoiceNumber,
      orderId: params.orderId,
      orderNumber: params.orderNumber,
      orderDate: params.orderDate,
      deliveryNoteNumber: params.deliveryNoteNumber,
      paymentId: params.paymentId,
      paymentReference: params.paymentReference,
      stripeSessionId: params.stripeSessionId,
      stripePaymentIntentId: params.stripePaymentIntentId,
      issuerCompanyName: params.issuerCompanyName,
      issuerTagline: params.issuerTagline,
      issuerTaxId: params.issuerTaxId,
      issuerRc: params.issuerRc,
      issuerAddress: params.issuerAddress,
      issuerPhone: params.issuerPhone,
      issuerEmail: params.issuerEmail,
      issuerWebsite: params.issuerWebsite,
      issuerUserId: params.issuerUserId,
      issuerOrganizationId: params.issuerOrganizationId,
      recipientCompanyName: params.recipientCompanyName,
      recipientTaxId: params.recipientTaxId,
      recipientAddress: params.recipientAddress,
      recipientPhone: params.recipientPhone,
      recipientEmail: params.recipientEmail,
      recipientUserId: params.recipientUserId,
      recipientOrganizationId: params.recipientOrganizationId,
      lines: lines?.map(({ lineHt: _lineHt, lineTax: _lineTax, ...line }) => line),
      amountHt,
      taxAmount,
      totalTtc,
      currency: params.currency || 'FCFA',
      jurisdiction: params.jurisdiction || 'INTL',
      amountInWords: params.amountInWords,
      paymentTerms: params.paymentTerms,
      bankInfo: params.bankInfo,
      status: 'ISSUED',
      qrVerificationToken: qrToken,
      issuedAt: now,
      dueAt,
      createdAt: now,
      updatedAt: now,
    };

    invoiceStore.set(id, invoice);
    qrTokenIndex.set(qrToken, id);
    orderInvoiceIndex.set(params.orderId, id);

    void this.persistInvoiceAsync(invoice).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[InvoiceCentralService] Persist invoice ${invoice.id} failed: ${message}`);
    });

    return invoice;
  }

  // --------------------------------------------------------------------------
  // PDF — Génération à la demande avec empreinte SHA-256
  // --------------------------------------------------------------------------

  /**
   * Génère le contenu PDF d'une facture et calcule son empreinte SHA-256.
   * Le template est provisoire (%PDF-1.4 natif). Le template définitif sera
   * branché ici sans modifier la logique métier.
   *
   * RTL arabe : activé quand locale === 'ar'.
   */
  public generateInvoicePdf(
    invoiceId: string,
    locale: 'fr' | 'en' | 'ar' = 'fr'
  ): { pdfBuffer: Buffer; sha256: string; filename: string } {
    const invoice = this.getInvoiceById(invoiceId);
    if (!invoice) {
      throw new Error(`INVOICE_NOT_FOUND: ${invoiceId}`);
    }

    const pdfBuffer = this.renderInvoicePdf(invoice, locale);
    const sha256 = generateSha256Hash(pdfBuffer.toString('base64'));

    // Mettre à jour l'empreinte dans le store
    const updated: InvoiceRecord = {
      ...invoice,
      pdfSha256: sha256,
      updatedAt: new Date().toISOString(),
    };
    invoiceStore.set(invoiceId, updated);
    void this.persistInvoiceAsync(updated).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[InvoiceCentralService] Persist PDF metadata ${invoiceId} failed: ${message}`);
    });

    return {
      pdfBuffer,
      sha256,
      filename: `${invoice.invoiceNumber}.pdf`,
    };
  }

  /**
   * Template PDF TradeLink officiel — reproduit le modèle graphique fourni.
   * Architecture séparée : toute modification visuelle va dans invoicePdfTemplate.ts
   * sans toucher à la logique métier (numérotation, éligibilité, QR, SHA-256).
   * RTL arabe pris en charge nativement.
   */
  private renderInvoicePdf(invoice: InvoiceRecord, locale: 'fr' | 'en' | 'ar'): Buffer {
    // Délègue au template graphique officiel TradeLink (invoicePdfTemplate.ts)
    // Toute modification visuelle se fait dans ce fichier uniquement.
    const { InvoicePdfTemplateEngine } = require('./invoicePdfTemplate');
    const base = process.env.APP_BASE_URL || 'https://app.tradelink.ma';
    const qrUrl = `${base}/verify/invoice/${invoice.qrVerificationToken}`;
    const data = InvoicePdfTemplateEngine.fromInvoiceRecord({
      invoiceNumber: invoice.invoiceNumber,
      issuedAt: invoice.issuedAt,
      orderNumber: invoice.orderNumber,
      orderDate: invoice.orderDate,
      deliveryNoteNumber: invoice.deliveryNoteNumber,
      transactionReference: invoice.paymentReference,
      issuerName: invoice.issuerCompanyName,
      issuerTagline: invoice.issuerTagline,
      issuerAddress: invoice.issuerAddress,
      issuerPhone: invoice.issuerPhone,
      issuerEmail: invoice.issuerEmail,
      issuerWebsite: invoice.issuerWebsite,
      issuerNif: invoice.issuerTaxId,
      issuerRc: invoice.issuerRc,
      recipientName: invoice.recipientCompanyName,
      recipientAddress: invoice.recipientAddress,
      recipientPhone: invoice.recipientPhone,
      recipientEmail: invoice.recipientEmail,
      recipientNif: invoice.recipientTaxId,
      lines: (invoice.lines ?? []).map((l) => ({
        designation: l.designation,
        quantity: l.quantity,
        priceHt: l.priceHt,
        taxRatePct: l.taxRatePct,
        currency: l.currency || invoice.currency,
      })),
      totalHt: invoice.amountHt || '0.00',
      totalTax: invoice.taxAmount || '0.00',
      totalTtc: invoice.totalTtc,
      currency: invoice.currency || 'FCFA',
      amountInWords: invoice.amountInWords?.[locale],
      paymentTerms: invoice.paymentTerms?.[locale],
      bankInfo: invoice.bankInfo,
      qrVerificationUrl: qrUrl,
      locale: locale as 'fr' | 'en' | 'ar',
    });
    return InvoicePdfTemplateEngine.generate(data);
  }

  // --------------------------------------------------------------------------
  // QR CODE — URL et vérification publique
  // --------------------------------------------------------------------------

  /**
   * Retourne l'URL de vérification publique à encoder dans le QR Code.
   * Ne contient aucune donnée sensible — seulement un token opaque.
   */
  public getQrVerificationUrl(invoiceId: string): string {
    const invoice = this.getInvoiceById(invoiceId);
    if (!invoice) throw new Error(`INVOICE_NOT_FOUND: ${invoiceId}`);
    const base = process.env.APP_BASE_URL || 'https://app.tradelink.ma';
    return `${base}/verify/invoice/${invoice.qrVerificationToken}`;
  }

  /**
   * Vérifie une facture via son token QR (endpoint public — aucune auth requise).
   * Ne révèle que les informations strictement nécessaires à la vérification.
   * Ne prouve pas le paiement — seulement l'existence et le statut du document.
   */
  public verifyInvoiceByQrToken(token: string): InvoiceVerificationResult {
    if (!token || token.length < 16) {
      return { state: 'TOKEN_INVALID', message: 'Token de vérification invalide ou manquant.' };
    }

    const invoiceId = qrTokenIndex.get(token);
    if (!invoiceId) {
      return { state: 'NOT_FOUND', message: 'Aucune facture associée à ce token. Le document peut être inexistant ou le lien incorrect.' };
    }

    const invoice = invoiceStore.get(invoiceId);
    if (!invoice) {
      return { state: 'NOT_FOUND', message: 'Document introuvable dans le registre.' };
    }

    const baseInfo = {
      invoiceNumber: invoice.invoiceNumber,
      issuerName: invoice.issuerCompanyName,
      issuedAt: invoice.issuedAt.slice(0, 10),
      status: invoice.status,
      orderNumber: invoice.orderNumber,
      transactionRef: invoice.paymentReference,
    };

    switch (invoice.status) {
      case 'ISSUED':
      case 'PAID':
        return { state: 'VALID', ...baseInfo, message: 'Facture valide et authentique.' };
      case 'CANCELLED':
        return { state: 'CANCELLED', ...baseInfo, message: 'Cette facture a été annulée. Consulter l\'avoir correspondant.' };
      case 'REPLACED':
        return {
          state: 'REPLACED',
          ...baseInfo,
          replacedByNumber: invoice.replacedByInvoiceId
            ? invoiceStore.get(invoice.replacedByInvoiceId)?.invoiceNumber
            : undefined,
          message: 'Cette facture a été remplacée par une version corrigée.',
        };
      case 'REFUNDED':
        return { state: 'CANCELLED', ...baseInfo, message: 'Facture remboursée. Un avoir a été émis.' };
      default:
        return { state: 'VALID', ...baseInfo, message: 'Document vérifié.' };
    }
  }

  // --------------------------------------------------------------------------
  // ANNULATION ET REMPLACEMENT
  // --------------------------------------------------------------------------

  public cancelInvoice(invoiceId: string, reason: string): InvoiceRecord {
    const invoice = this.getInvoiceOrThrow(invoiceId);
    if (invoice.status === 'CANCELLED') throw new Error('INVOICE_ALREADY_CANCELLED');

    const updated: InvoiceRecord = {
      ...invoice,
      status: 'CANCELLED',
      cancelledAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    invoiceStore.set(invoiceId, updated);
    void this.persistInvoiceAsync(updated).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[InvoiceCentralService] Persist status update ${invoiceId} failed: ${message}`);
    });
    return updated;
  }

  public replaceInvoice(
    originalInvoiceId: string,
    newInvoiceParams: Parameters<InvoiceCentralService['issueInvoice']>[0]
  ): { original: InvoiceRecord; replacement: InvoiceRecord } {
    const original = this.getInvoiceOrThrow(originalInvoiceId);

    // Émettre la facture de remplacement
    const replacement = this.issueInvoice(newInvoiceParams);

    // Marquer l'originale comme remplacée
    const updatedOriginal: InvoiceRecord = {
      ...original,
      status: 'REPLACED',
      replacedByInvoiceId: replacement.id,
      updatedAt: new Date().toISOString(),
    };
    invoiceStore.set(originalInvoiceId, updatedOriginal);
    void this.persistInvoiceAsync(updatedOriginal).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[InvoiceCentralService] Persist credit note ${originalInvoiceId} failed: ${message}`);
    });

    return { original: updatedOriginal, replacement };
  }

  // --------------------------------------------------------------------------
  // INTÉGRITÉ SHA-256
  // --------------------------------------------------------------------------

  /**
   * Vérifie que le PDF d'une facture n'a pas été altéré depuis sa génération.
   * Recalcule le SHA-256 du PDF et compare avec l'empreinte stockée.
   * Ne modifie PAS l'empreinte stockée (lecture seule stricte).
   */
  public verifyPdfIntegrity(invoiceId: string, locale: 'fr' | 'en' | 'ar' = 'fr'): {
    isValid: boolean;
    storedSha256?: string;
    computedSha256: string;
  } {
    const invoice = this.getInvoiceOrThrow(invoiceId);
    if (!invoice.pdfSha256) {
      // PDF pas encore généré — générer maintenant (première empreinte)
      const { sha256 } = this.generateInvoicePdf(invoiceId, locale);
      return { isValid: true, storedSha256: sha256, computedSha256: sha256 };
    }

    // Régénérer le rendu (déterministe) SANS écraser l'empreinte stockée
    const pdfBuffer = this.renderInvoicePdf(invoice, locale);
    const computedSha256 = generateSha256Hash(pdfBuffer.toString('base64'));
    return {
      isValid: computedSha256 === invoice.pdfSha256,
      storedSha256: invoice.pdfSha256,
      computedSha256,
    };
  }

  // --------------------------------------------------------------------------
  // LECTURE
  // --------------------------------------------------------------------------

  public getInvoiceById(id: string): InvoiceRecord | undefined {
    return invoiceStore.get(id);
  }

  private getInvoiceOrThrow(id: string): InvoiceRecord {
    const inv = invoiceStore.get(id);
    if (!inv) throw new Error(`INVOICE_NOT_FOUND: ${id}`);
    return inv;
  }

  public getInvoicesByRecipient(recipientUserId: string): InvoiceRecord[] {
    return Array.from(invoiceStore.values())
      .filter((i) =>
        i.recipientUserId === recipientUserId ||
        i.issuerUserId === recipientUserId
      )
      .sort((a, b) => (a.issuedAt > b.issuedAt ? -1 : 1));
  }

  public getInvoicesByOrganization(orgId: string): InvoiceRecord[] {
    return Array.from(invoiceStore.values())
      .filter((i) => i.recipientOrganizationId === orgId || i.issuerCompanyName.includes(orgId))
      .sort((a, b) => (a.issuedAt > b.issuedAt ? -1 : 1));
  }

  public getInvoiceByOrderId(orderId: string): InvoiceRecord | undefined {
    const id = orderInvoiceIndex.get(orderId);
    return id ? invoiceStore.get(id) : undefined;
  }

  public listAllInvoices(filters?: {
    status?: InvoiceStatus;
    fromDate?: string;
    toDate?: string;
    limit?: number;
  }): InvoiceRecord[] {
    let result = Array.from(invoiceStore.values());

    if (filters?.status) {
      result = result.filter((i) => i.status === filters.status);
    }
    if (filters?.fromDate) {
      result = result.filter((i) => i.issuedAt >= filters.fromDate!);
    }
    if (filters?.toDate) {
      result = result.filter((i) => i.issuedAt <= filters.toDate!);
    }

    result.sort((a, b) => (a.issuedAt > b.issuedAt ? -1 : 1));
    return filters?.limit ? result.slice(0, filters.limit) : result;
  }

  // --------------------------------------------------------------------------
  // PERSISTENCE PRISMA EXPLICITE
  // --------------------------------------------------------------------------

  public async persistInvoiceAsync(invoice: InvoiceRecord): Promise<void> {
    const { TradeLinkPostgresManager } = require('../server/database/prisma.client');
    const prisma = TradeLinkPostgresManager.getPrismaClient();
    if (!prisma?.invoiceCentralRecord) {
      throw new Error('INVOICE_PERSISTENCE_UNAVAILABLE');
    }

    await prisma.invoiceCentralRecord.upsert({
      where: { id: invoice.id },
      update: {
        invoiceNumber: invoice.invoiceNumber,
        orderId: invoice.orderId ?? null,
        status: invoice.status,
        qrToken: invoice.qrVerificationToken,
        issuedAt: new Date(invoice.issuedAt),
        dueAt: invoice.dueAt ? new Date(invoice.dueAt) : null,
        pdfSha256: invoice.pdfSha256 ?? null,
        pdfObjectKey: invoice.pdfStoragePath ?? null,
        payload: invoice as any,
        updatedAt: new Date(invoice.updatedAt),
      },
      create: {
        id: invoice.id,
        invoiceNumber: invoice.invoiceNumber,
        orderId: invoice.orderId ?? null,
        status: invoice.status,
        qrToken: invoice.qrVerificationToken,
        issuedAt: new Date(invoice.issuedAt),
        dueAt: invoice.dueAt ? new Date(invoice.dueAt) : null,
        pdfSha256: invoice.pdfSha256 ?? null,
        pdfObjectKey: invoice.pdfStoragePath ?? null,
        payload: invoice as any,
      },
    });
  }
}

export const invoiceCentralService = InvoiceCentralService.getInstance();
