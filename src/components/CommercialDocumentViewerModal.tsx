// Vibe — TRADELINK V6.0 : Performance, Security & Reliability First.
// ============================================================================
// TRADELINK V6.0 — COMPOSANT DE VISUALISATION ET GESTION DES DOCUMENTS COMMERCIAUX
// Prévisualisation trilingue (FR/EN/AR), Scellement SHA-256, Téléchargement PDF %PDF-1.4,
// Liens temporaires présignés (900s), Vérification d'intégrité et Émission d'Avoirs
// ============================================================================

import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Download,
  Share2,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
  CheckCircle2,
  Globe,
  Building,
  Truck,
  Hash,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { clientWorkspaceApi } from '../services/clientWorkspaceApi';
import { CommercialDocumentRecord, Locale } from '../types';
import { Button, Badge, Modal } from './ui/DesignSystem';
import { TAX_JURISDICTIONS } from '../services/billingDocumentEngine';

interface Props {
  document: CommercialDocumentRecord | null;
  onClose: () => void;
  onDocumentChanged?: () => void;
  serverBacked?: boolean;
}

export const CommercialDocumentViewerModal: React.FC<Props> = ({
  document: doc,
  onClose,
  onDocumentChanged,
  serverBacked = false,
}) => {
  const {
    locale: appLocale,
    currentUser,
    downloadCommercialDocumentPdfAction,
    verifyDocumentSealAction,
    createCreditNoteAction,
    notifyToast,
  } = useApp();
  const { t } = useTranslation();

  const [displayLocale, setDisplayLocale] = useState<Locale>(appLocale || 'fr');
  const [isVerifyingSeal, setIsVerifyingSeal] = useState(false);
  const [verificationResult, setVerificationResult] = useState<{
    tested: boolean;
    isAuthentic: boolean;
    hash: string;
  } | null>(null);

  // État de la modal d'émission d'avoir
  const [showCreditNoteModal, setShowCreditNoteModal] = useState(false);
  const [creditReason, setCreditReason] = useState('');
  const [isSubmittingCredit, setIsSubmittingCredit] = useState(false);

  if (!doc) return null;

  const jurisdictionConfig = TAX_JURISDICTIONS[doc.jurisdiction] || TAX_JURISDICTIONS.FR_UE;
  const isRtl = displayLocale === 'ar';

  const docTypeLabels: Record<string, Record<Locale, string>> = {
    QUOTE: { fr: 'DEVIS COMMERCIAL', en: 'COMMERCIAL QUOTE', ar: 'عرض سعر تجاري', es: 'PRESUPUESTO COMERCIAL' },
    PURCHASE_ORDER: { fr: 'BON DE COMMANDE', en: 'PURCHASE ORDER', ar: 'أمر شراء', es: 'ORDEN DE COMPRA' },
    ORDER_CONFIRMATION: { fr: 'CONFIRMATION DE COMMANDE', en: 'ORDER CONFIRMATION', ar: 'تأكيد الطلب', es: 'CONFIRMACIÓN DE PEDIDO' },
    COMMERCIAL_INVOICE: { fr: 'FACTURE COMMERCIALE', en: 'COMMERCIAL INVOICE', ar: 'فاتورة تجارية', es: 'FACTURA COMERCIAL' },
    CREDIT_NOTE: { fr: 'FACTURE D’AVOIR / RECTIFICATION', en: 'CREDIT NOTE', ar: 'إشعار دائن / فاتورة تسوية', es: 'NOTA DE CRÉDITO / RECTIFICACIÓN' },
    PAYMENT_RECEIPT: { fr: 'REÇU DE RÈGLEMENT', en: 'PAYMENT RECEIPT', ar: 'إيصال دفع', es: 'RECIBO DE PAGO' },
    DELIVERY_NOTE: { fr: 'BON DE LIVRAISON', en: 'DELIVERY NOTE', ar: 'إشعار تسليم', es: 'ALBARÁN DE ENTREGA' },
    TRANSPORT_DOCUMENT: { fr: 'DOCUMENT DE TRANSPORT e-CMR', en: 'e-CMR TRANSPORT DOCUMENT', ar: 'وثيقة نقل دولية e-CMR', es: 'DOCUMENTO DE TRANSPORTE e-CMR' },
  };

  const currentTypeLabel = docTypeLabels[doc.documentType]?.[displayLocale] || doc.documentType;

  const getSupportedLocale = () =>
    displayLocale === 'en' || displayLocale === 'ar' ? displayLocale : 'fr';

  const handleDownloadPdf = async () => {
    try {
      if (serverBacked) {
        await clientWorkspaceApi.downloadCommercialDocumentPdf(doc.id, getSupportedLocale());
      } else {
        const result = downloadCommercialDocumentPdfAction(doc.id, displayLocale);
        if (!result.ok) throw new Error(result.error || t('buyer_workspace.document_viewer.download_failed'));
      }
      notifyToast(t('buyer_workspace.document_viewer.downloaded'), 'success');
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.document_viewer.download_failed'), 'error');
    }
  };

  const handleCopyLink = async () => {
    try {
      const result = await clientWorkspaceApi.createCommercialDocumentDownloadToken(doc.id);
      const url = new URL(result.downloadUrl, window.location.origin);
      url.searchParams.set('locale', getSupportedLocale());
      await navigator.clipboard.writeText(url.toString());
      notifyToast(t('buyer_workspace.document_viewer.temporary_link_copied'), 'success');
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.document_viewer.temporary_link_failed'), 'error');
    }
  };

  const handleVerifySeal = async () => {
    setIsVerifyingSeal(true);
    try {
      const result = serverBacked
        ? await clientWorkspaceApi.getCommercialDocumentPreview(doc.id, getSupportedLocale())
        : verifyDocumentSealAction(doc.id);
      if ('ok' in result && !result.ok) {
        throw new Error(t('buyer_workspace.document_viewer.seal_verify_failed'));
      }
      setVerificationResult({
        tested: true,
        isAuthentic: 'isSealValid' in result ? result.isSealValid : result.isAuthentic,
        hash: 'document' in result ? result.document.digitalSealSha256 : result.storedHash,
      });
      notifyToast(
        ('isSealValid' in result ? result.isSealValid : result.isAuthentic)
          ? t('buyer_workspace.document_viewer.seal_valid_toast')
          : t('buyer_workspace.document_viewer.seal_invalid_toast'),
        ('isSealValid' in result ? result.isSealValid : result.isAuthentic) ? 'success' : 'error'
      );
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.document_viewer.seal_verify_failed'), 'error');
    } finally {
      setIsVerifyingSeal(false);
    }
  };

  const handleEmitCreditNote = async () => {
    if (!creditReason.trim()) {
      notifyToast(t('buyer_workspace.document_viewer.credit_note_reason_required'), 'warning');
      return;
    }
    setIsSubmittingCredit(true);
    try {
      let creditNoteNumber: string;
      if (serverBacked) {
        const result = await clientWorkspaceApi.createCommercialCreditNote(doc.id, creditReason);
        creditNoteNumber = result.creditNote.documentNumber;
        onDocumentChanged?.();
      } else {
        const result = createCreditNoteAction(doc.id, creditReason);
        if (!result.ok || !result.creditNote) {
          throw new Error(result.error || t('buyer_workspace.document_viewer.credit_note_failed'));
        }
        creditNoteNumber = result.creditNote.documentNumber;
      }
      setShowCreditNoteModal(false);
      setCreditReason('');
      notifyToast(t('buyer_workspace.document_viewer.credit_note_issued', { number: creditNoteNumber }), 'success');
      onClose();
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.document_viewer.credit_note_failed'), 'error');
    } finally {
      setIsSubmittingCredit(false);
    }
  };

  const canEmitCreditNote =
    doc.documentType === 'COMMERCIAL_INVOICE' &&
    doc.status !== 'CANCELLED' &&
    (currentUser.role === 'ADMIN' || currentUser.role === 'FOURNISSEUR');

  return (
    <>
      <Modal
        open={true}
        onClose={onClose}
        title={`${currentTypeLabel} — ${doc.documentNumber}`}
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-6 text-slate-800 dark:text-slate-100">
          {/* BARRE D'OUTILS SUPÉRIEURE */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-2xl bg-slate-100 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800/70">
            {/* SÉLECTEUR DE LANGUE INFORMATIVE */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <Globe className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                {t('buyer_workspace.document_viewer.informative_view')}
              </span>
              <div className="inline-flex rounded-xl bg-white dark:bg-[#0E3A3F] p-0.5 border border-slate-200 dark:border-teal-700/60 text-xs">
                {(['fr', 'en', 'ar'] as Locale[]).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setDisplayLocale(l)}
                    className={`px-2.5 py-1 rounded-lg font-bold uppercase transition-all ${
                      displayLocale === l
                        ? 'bg-[#E85D22] text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>

            {/* ACTIONS DOCUMENT */}
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" loading={isVerifyingSeal} onClick={() => void handleVerifySeal()}>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                {t('buyer_workspace.document_viewer.verify_seal')}
              </Button>
              {serverBacked && (
                <Button size="sm" variant="secondary" onClick={() => void handleCopyLink()}>
                  <Share2 className="w-3.5 h-3.5 text-sky-600" />
                  {t('buyer_workspace.document_viewer.temporary_link')}
                </Button>
              )}
              <Button size="sm" variant="primary" onClick={() => void handleDownloadPdf()}>
                <Download className="w-3.5 h-3.5" />
                {t('buyer_workspace.document_viewer.download_pdf')}
              </Button>
              {canEmitCreditNote && (
                <Button size="sm" variant="danger" onClick={() => setShowCreditNoteModal(true)}>
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t('buyer_workspace.document_viewer.issue_credit_note')}
                </Button>
              )}
            </div>
          </div>

          {/* RÉSULTAT DE VÉRIFICATION DU SCEAU */}
          {verificationResult && (
            <div
              className={`p-3 rounded-xl border flex items-center justify-between text-xs ${
                verificationResult.isAuthentic
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-300 dark:border-red-700 text-red-800 dark:text-red-200'
              }`}
            >
              <div className="flex items-center gap-2">
                {verificationResult.isAuthentic ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                )}
                <div>
                  <span className="font-bold">
                    {verificationResult.isAuthentic
                      ? t('buyer_workspace.document_viewer.seal_valid')
                      : t('buyer_workspace.document_viewer.seal_invalid')}
                  </span>
                  <p className="font-mono text-[10px] opacity-80 truncate max-w-xl">
                    Empreinte numérique : {verificationResult.hash}
                  </p>
                </div>
              </div>
              <Badge variant={verificationResult.isAuthentic ? 'success' : 'danger'}>
                {verificationResult.isAuthentic
                  ? t('buyer_workspace.document_viewer.certified')
                  : t('buyer_workspace.document_viewer.altered')}
              </Badge>
            </div>
          )}

          {/* VUE PAPIER DU DOCUMENT */}
          <div
            dir={isRtl ? 'rtl' : 'ltr'}
            className="p-6 md:p-8 rounded-2xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 shadow-md space-y-6 text-xs"
          >
            {/* EN-TÊTE DU DOCUMENT */}
            <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-slate-200 dark:border-teal-800/80">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-black text-xl tracking-wider text-[#0B3438] dark:text-teal-400">
                    TRADELINK
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300">
                    B2B CLOUD
                  </span>
                </div>
                <h2 className="text-lg font-black text-[#E85D22]">{currentTypeLabel}</h2>
                <div className="flex items-center gap-2 font-mono text-xs text-slate-500">
                  <Hash className="w-3.5 h-3.5" />
                  <strong className="text-slate-800 dark:text-slate-100">{doc.documentNumber}</strong>
                  <span>• {t('buyer_workspace.document_viewer.version', { version: doc.version })}</span>
                </div>
              </div>

              <div className="text-right space-y-1">
                <Badge
                  variant={
                    doc.status === 'PAID'
                      ? 'success'
                      : doc.status === 'CANCELLED'
                      ? 'danger'
                      : doc.status === 'ISSUED'
                      ? 'info'
                      : 'neutral'
                  }
                >
                  {t(`buyer_workspace.statuses.${doc.status}`, { defaultValue: doc.status })}
                </Badge>
                <div className="text-[11px] text-slate-500 space-y-0.5 pt-1">
                  <p>
                    {t('buyer_workspace.document_viewer.issued_date')} <strong className="font-mono text-slate-700 dark:text-slate-200">{doc.issuedAt.slice(0, 10)}</strong>
                  </p>
                  {doc.dueAt && (
                    <p>
                      {t('buyer_workspace.document_viewer.due_date')} <strong className="font-mono text-slate-700 dark:text-slate-200">{doc.dueAt.slice(0, 10)}</strong>
                    </p>
                  )}
                  {doc.orderNumber && (
                    <p>
                      {t('buyer_workspace.document_viewer.order_reference')} <strong className="font-mono text-slate-700 dark:text-slate-200">{doc.orderNumber}</strong>
                    </p>
                  )}
                  {doc.originalInvoiceNumber && (
                    <p className="text-[#E85D22] font-semibold">
                      {t('buyer_workspace.document_viewer.credit_note_invoice')} {doc.originalInvoiceNumber}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* PARTIES : ÉMETTEUR & DESTINATAIRE */}
            <div className="grid md:grid-cols-2 gap-6 p-4 rounded-xl bg-slate-50 dark:bg-[#0B3438]/40 border border-slate-200 dark:border-teal-800/60">
              {/* ÉMETTEUR */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-400 flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5" />
                  {t('buyer_workspace.document_viewer.issuer')}
                </span>
                <p className="font-bold text-sm text-slate-900 dark:text-white">
                  {doc.issuer.companyName}
                </p>
                {doc.issuer.legalForm && <p className="text-slate-500">{doc.issuer.legalForm}</p>}
                <p className="text-slate-600 dark:text-slate-300">
                  {doc.issuer.address}, {doc.issuer.postalCode} {doc.issuer.city} ({doc.issuer.country})
                </p>
                {doc.issuer.taxId && (
                  <p className="font-mono text-[11px]">
                    {t('buyer_workspace.document_viewer.tax_id')} <strong>{doc.issuer.taxId}</strong>
                  </p>
                )}
                {doc.issuer.registrationNumber && (
                  <p className="font-mono text-[11px] text-slate-500">
                    {t('buyer_workspace.document_viewer.registration')} {doc.issuer.registrationNumber}
                  </p>
                )}
              </div>

              {/* DESTINATAIRE */}
              <div className="space-y-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#E85D22] flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5" />
                  {t('buyer_workspace.document_viewer.recipient')}
                </span>
                <p className="font-bold text-sm text-slate-900 dark:text-white">
                  {doc.recipient.companyName}
                </p>
                {doc.recipient.legalForm && <p className="text-slate-500">{doc.recipient.legalForm}</p>}
                <p className="text-slate-600 dark:text-slate-300">
                  {doc.recipient.address}, {doc.recipient.postalCode} {doc.recipient.city} ({doc.recipient.country})
                </p>
                {doc.recipient.taxId && (
                  <p className="font-mono text-[11px]">
                    {t('buyer_workspace.document_viewer.tax_id')} <strong>{doc.recipient.taxId}</strong>
                  </p>
                )}
                {doc.recipient.registrationNumber && (
                  <p className="font-mono text-[11px] text-slate-500">
                    {t('buyer_workspace.document_viewer.registration')} {doc.recipient.registrationNumber}
                  </p>
                )}
              </div>
            </div>

            {/* DÉTAILS DU TRANSPORT SI APPLICABLE */}
            {doc.transportDetails && (
              <div className="p-3 rounded-xl bg-teal-50 dark:bg-teal-950/20 border border-teal-200 dark:border-teal-800 text-[11px] space-y-1">
                <div className="flex items-center gap-1.5 font-bold text-teal-800 dark:text-teal-300">
                  <Truck className="w-3.5 h-3.5" />
                  {t('buyer_workspace.document_viewer.transport_details')}
                </div>
                <div className="grid sm:grid-cols-3 gap-2 text-slate-600 dark:text-slate-300">
                  <p>{t('buyer_workspace.document_viewer.vehicle')} <strong className="font-mono">{doc.transportDetails.licensePlate}</strong></p>
                  <p>{t('buyer_workspace.document_viewer.driver')} <strong>{doc.transportDetails.driverName}</strong></p>
                  {doc.transportDetails.cmrNumber && (
                    <p>{t('buyer_workspace.document_viewer.cmr')} <strong className="font-mono">{doc.transportDetails.cmrNumber}</strong></p>
                  )}
                  {doc.transportDetails.targetTemperatureRange && (
                    <p>{t('buyer_workspace.document_viewer.temperature')} <strong className="font-mono text-cyan-600">{doc.transportDetails.targetTemperatureRange}</strong></p>
                  )}
                </div>
              </div>
            )}

            {/* MOTIF DE L'AVOIR SI APPLICABLE */}
            {doc.creditNoteReason && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200">
                <strong>{t('buyer_workspace.document_viewer.credit_note_reason')}</strong> {doc.creditNoteReason}
              </div>
            )}

            {/* TABLEAU DES LIGNES DU DOCUMENT */}
            <div className="overflow-x-auto border border-slate-200 dark:border-teal-800 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 dark:bg-[#0B3438] text-slate-700 dark:text-slate-200 font-bold border-b border-slate-200 dark:border-teal-800">
                  <tr>
                    <th className="py-2.5 px-3">{t('buyer_workspace.document_viewer.sku')}</th>
                    <th className="py-2.5 px-3">{t('buyer_workspace.document_viewer.description')}</th>
                    <th className="py-2.5 px-3 text-right">{t('buyer_workspace.document_viewer.quantity')}</th>
                    <th className="py-2.5 px-3 text-right">{t('buyer_workspace.document_viewer.unit_price')}</th>
                    <th className="py-2.5 px-3 text-right">{t('buyer_workspace.document_viewer.discount')}</th>
                    <th className="py-2.5 px-3 text-right">{t('buyer_workspace.document_viewer.tax_rate')}</th>
                    <th className="py-2.5 px-3 text-right">{t('buyer_workspace.document_viewer.net_total')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-teal-800/40 font-mono">
                  {doc.lines.map((line, idx) => {
                    const desc = line.description[displayLocale] || line.description.fr;
                    return (
                      <tr key={line.id || idx} className="hover:bg-slate-50 dark:hover:bg-[#0E3A3F]/50">
                        <td className="py-2 px-3 font-bold text-slate-800 dark:text-slate-200">{line.sku}</td>
                        <td className="py-2 px-3 font-sans">{desc}</td>
                        <td className="py-2 px-3 text-right">{line.quantity} {line.unit}</td>
                        <td className="py-2 px-3 text-right">{line.unitPrice}</td>
                        <td className="py-2 px-3 text-right text-slate-500">{line.discountPct || '0.00'}%</td>
                        <td className="py-2 px-3 text-right">{line.taxRatePct}%</td>
                        <td className="py-2 px-3 text-right font-bold text-slate-900 dark:text-white">
                          {line.totalLineHt} {doc.currency}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* DÉCOMPTE FISCAL ET TOTAUX DÉTERMINISTES */}
            <div className="grid md:grid-cols-2 gap-6 items-start pt-2">
              {/* CONDITIONS ET MENTIONS LÉGALES */}
              <div className="space-y-3 text-[11px] text-slate-500 dark:text-slate-400">
                <div>
                  <strong className="text-slate-700 dark:text-slate-200 block mb-1">
                    {t('buyer_workspace.document_viewer.payment_terms')}
                  </strong>
                  <p>{doc.paymentTerms[displayLocale] || doc.paymentTerms.fr}</p>
                  <p>{doc.latePaymentPenalties[displayLocale] || doc.latePaymentPenalties.fr}</p>
                </div>
                <div>
                  <strong className="text-slate-700 dark:text-slate-200 block mb-1">
                    {t('buyer_workspace.document_viewer.legal_notices', {
                      jurisdiction: jurisdictionConfig.name[displayLocale] || jurisdictionConfig.name.fr,
                    })}
                  </strong>
                  <p className="italic">{doc.legalNotice[displayLocale] || doc.legalNotice.fr}</p>
                </div>
              </div>

              {/* BLOC DES TOTAUX DÉTERMINISTES */}
              <div className="space-y-1.5 p-4 rounded-xl bg-slate-50 dark:bg-[#0B3438]/50 border border-slate-200 dark:border-teal-800 font-mono text-xs">
                <div className="flex justify-between py-0.5">
                  <span className="text-slate-500">{t('buyer_workspace.document_viewer.gross_subtotal')}</span>
                  <span>{doc.subtotalHt} {doc.currency}</span>
                </div>
                {parseFloat(doc.totalDiscountAmount) > 0 && (
                  <div className="flex justify-between py-0.5 text-[#E85D22]">
                    <span>{t('buyer_workspace.document_viewer.discounts')}</span>
                    <span>- {doc.totalDiscountAmount} {doc.currency}</span>
                  </div>
                )}
                <div className="flex justify-between py-0.5 font-bold">
                  <span>{t('buyer_workspace.document_viewer.commercial_net')}</span>
                  <span>{doc.netCommercialHt} {doc.currency}</span>
                </div>
                {parseFloat(doc.shippingAmount) > 0 && (
                  <div className="flex justify-between py-0.5">
                    <span className="text-slate-500">{t('buyer_workspace.document_viewer.freight')}</span>
                    <span>{doc.shippingAmount} {doc.currency}</span>
                  </div>
                )}

                {/* DÉCOMPOSITION TVA */}
                <div className="pt-2 border-t border-slate-200 dark:border-teal-800 space-y-1">
                  {doc.taxBreakdown.map((tx, i) => (
                    <div key={i} className="flex justify-between text-[11px] text-slate-500">
                      <span>{t('buyer_workspace.document_viewer.tax_on_base', { rate: tx.ratePct, base: tx.taxableBase })}</span>
                      <span>{tx.taxAmount} {doc.currency}</span>
                    </div>
                  ))}
                  <div className="flex justify-between font-semibold pt-1">
                    <span>{t('buyer_workspace.document_viewer.total_taxes')}</span>
                    <span>{doc.totalTaxAmount} {doc.currency}</span>
                  </div>
                </div>

                {doc.fiscalStampAmount && parseFloat(doc.fiscalStampAmount) > 0 && (
                  <div className="flex justify-between text-teal-600 dark:text-teal-400 pt-1">
                    <span>{t('buyer_workspace.document_viewer.fiscal_stamp')}</span>
                    <span>{doc.fiscalStampAmount} {doc.currency}</span>
                  </div>
                )}

                {/* TOTAL TTC FINAL */}
                <div className="flex justify-between items-baseline pt-3 border-t-2 border-slate-300 dark:border-teal-700 text-sm font-black text-[#E85D22]">
                  <span>{t('buyer_workspace.document_viewer.total_due')}</span>
                  <span className="text-base">{doc.totalTtc} {doc.currency}</span>
                </div>

                {/* MONTANT EN TOUTES LETTRES */}
                <div className="pt-2 font-sans italic text-[11px] text-slate-500 dark:text-slate-400">
                  {t('buyer_workspace.document_viewer.amount_in_words')}<br />
                  <strong className="font-semibold text-slate-700 dark:text-slate-200">
                    {doc.amountInWords[displayLocale] || doc.amountInWords.fr}
                  </strong>
                </div>
              </div>
            </div>

            {/* SCEAU CRYPTOGRAPHIQUE SHA-256 */}
            <div className="pt-4 border-t border-slate-200 dark:border-teal-800 flex flex-wrap items-center justify-between gap-3 text-[10px] font-mono text-slate-500">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>
                  {t('buyer_workspace.document_viewer.seal_label')} <strong className="text-slate-700 dark:text-slate-300">{doc.digitalSealSha256}</strong>
                </span>
              </div>
              <div className="text-right">
                <span>{t('buyer_workspace.document_viewer.engine_seal')}</span>
              </div>
            </div>
          </div>
        </div>
      </Modal>

      {/* SOUS-MODAL : ÉMISSION D'AVOIR / RECTIFICATION FISCALE */}
      {showCreditNoteModal && (
        <Modal
          open={true}
          onClose={() => setShowCreditNoteModal(false)}
          title={t('buyer_workspace.document_viewer.credit_note_title', { number: doc.documentNumber })}
          maxWidthClass="max-w-lg"
        >
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200">
              <strong>{t('buyer_workspace.document_viewer.fiscal_rule')}</strong>
              <p className="mt-1">
                {t('buyer_workspace.document_viewer.fiscal_rule_description')}
              </p>
            </div>

            <div>
              <label className="block font-bold mb-1">
                {t('buyer_workspace.document_viewer.credit_note_reason_label')}
              </label>
              <textarea
                value={creditReason}
                onChange={(e) => setCreditReason(e.target.value)}
                placeholder={t('buyer_workspace.document_viewer.credit_note_reason_placeholder')}
                rows={3}
                className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-teal-700 bg-white dark:bg-[#071E22] text-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="secondary" onClick={() => setShowCreditNoteModal(false)}>
                {t('buyer_workspace.document_viewer.cancel')}
              </Button>
              <Button
                size="sm"
                variant="danger"
                loading={isSubmittingCredit}
                onClick={handleEmitCreditNote}
              >
                {t('buyer_workspace.document_viewer.confirm_credit_note')}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
};
