// ============================================================================
// TRADELINK V6.2 — COMPOSANT PRÉVISUALISATION DE FACTURE
// Affiche un aperçu HTML fidèle au modèle PDF TradeLink,
// permet le changement de langue FR/EN/AR, et déclenche le téléchargement PDF.
// Architecture : aperçu HTML partagé + download PDF via /api/v1/invoices/:id/pdf
// ============================================================================

import React, { useState, useCallback, useEffect } from 'react';
import { X, Download, Globe2, ExternalLink } from 'lucide-react';
import QRCode from 'qrcode';
import { useApp } from '../../contexts/AppContext';
import { buildAuthHeaders } from '../../services/authTokenStorage';

// ============================================================================
// TYPES
// ============================================================================

export type InvoicePreviewLocale = 'fr' | 'en' | 'ar';

export interface InvoicePreviewLine {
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

export interface InvoicePreviewData {
  id: string;
  invoiceNumber: string;
  issuedAt: string;
  dueAt?: string;
  status: string;
  orderNumber?: string;
  orderDate?: string;
  deliveryNoteNumber?: string;
  transactionRef?: string;
  issuerName: string;
  issuerTagline?: string;
  issuerAddress?: string;
  issuerPhone?: string;
  issuerEmail?: string;
  issuerWebsite?: string;
  issuerNif?: string;
  issuerRc?: string;
  recipientName: string;
  recipientAddress?: string;
  recipientPhone?: string;
  recipientEmail?: string;
  recipientNif?: string;
  lines?: InvoicePreviewLine[];
  totalHt: string;
  totalTax: string;
  totalTtc: string;
  currency: string;
  amountInWords?: Record<'fr' | 'en' | 'ar', string>;
  paymentTerms?: Record<'fr' | 'en' | 'ar', string>;
  bankInfo?: {
    bankName?: string;
    rib?: string;
    iban?: string;
    swift?: string;
  };
  qrVerificationToken: string;
}

interface Props {
  invoice: InvoicePreviewData;
  onClose: () => void;
}

// ============================================================================
// TRADUCTIONS DU COMPOSANT
// ============================================================================

const T: Record<InvoicePreviewLocale, Record<string, string>> = {
  fr: {
    title: 'Prévisualisation de facture',
    invoiceTitle: 'FACTURE',
    num: 'N°',
    date: 'Date :',
    scan: 'Scannez pour vérifier l\'authenticité',
    emetteur: 'ÉMETTEUR',
    destinataire: 'DESTINATAIRE',
    bc_num: 'N° Bon de Commande',
    bc_date: 'Date Bon de Commande',
    bl: 'Bon de Livraison',
    tx_ref: 'Réf. Transaction',
    col_num: '#',
    col_design: 'DÉSIGNATION',
    col_qty: 'QTÉ',
    col_pu: 'PRIX HT',
    col_tva: 'TVA',
    col_ttc: 'TOTAL TTC',
    arrested: 'ARRÊTÉE LA PRÉSENTE FACTURE À LA SOMME DE :',
    total_ht: 'Total HT :',
    total_tva: 'Total TVA :',
    total_ttc: 'TOTAL TTC :',
    pmt_title: 'CONDITIONS DE PAIEMENT',
    bank_title: 'COORDONNÉES BANCAIRES',
    stamp: 'Cachet & Signature',
    footer_thanks: 'Merci pour votre confiance !',
    footer_sub: 'Nous restons à votre service pour toute information complémentaire.',
    nif: 'NIF :',
    rc: 'RC :',
    download: 'Télécharger PDF',
    downloading: 'Génération du PDF…',
    verify: 'Vérifier QR',
    close: 'Fermer',
    status_valid: 'VALIDE',
    status_cancelled: 'ANNULÉE',
    status_replaced: 'REMPLACÉE',
  },
  en: {
    title: 'Invoice Preview',
    invoiceTitle: 'INVOICE',
    num: 'No.',
    date: 'Date:',
    scan: 'Scan to verify authenticity',
    emetteur: 'ISSUER',
    destinataire: 'RECIPIENT',
    bc_num: 'Purchase Order No.',
    bc_date: 'P.O. Date',
    bl: 'Delivery Note',
    tx_ref: 'Transaction Ref.',
    col_num: '#',
    col_design: 'DESCRIPTION',
    col_qty: 'QTY',
    col_pu: 'UNIT PRICE',
    col_tva: 'TAX',
    col_ttc: 'TOTAL',
    arrested: 'TOTAL AMOUNT IN WORDS:',
    total_ht: 'Net Amount:',
    total_tva: 'Total Tax:',
    total_ttc: 'TOTAL DUE:',
    pmt_title: 'PAYMENT TERMS',
    bank_title: 'BANK DETAILS',
    stamp: 'Stamp & Signature',
    footer_thanks: 'Thank you for your trust!',
    footer_sub: 'We remain at your service for any further information.',
    nif: 'Tax ID:',
    rc: 'Reg. No.:',
    download: 'Download PDF',
    downloading: 'Generating PDF…',
    verify: 'Verify QR',
    close: 'Close',
    status_valid: 'VALID',
    status_cancelled: 'CANCELLED',
    status_replaced: 'REPLACED',
  },
  ar: {
    title: 'معاينة الفاتورة',
    invoiceTitle: 'فاتورة تجارية',
    num: 'رقم:',
    date: 'التاريخ:',
    scan: 'امسح للتحقق من الصحة',
    emetteur: 'المُصدِر',
    destinataire: 'المُستلِم',
    bc_num: 'رقم أمر الشراء',
    bc_date: 'تاريخ أمر الشراء',
    bl: 'سند التسليم',
    tx_ref: 'مرجع المعاملة',
    col_num: '#',
    col_design: 'التعيين',
    col_qty: 'الكمية',
    col_pu: 'سعر الوحدة',
    col_tva: 'الضريبة',
    col_ttc: 'الإجمالي',
    arrested: 'المبلغ الإجمالي كتابةً:',
    total_ht: 'المجموع الصافي:',
    total_tva: 'إجمالي الضريبة:',
    total_ttc: 'المجموع الكلي:',
    pmt_title: 'شروط الدفع',
    bank_title: 'البيانات المصرفية',
    stamp: 'الختم والتوقيع',
    footer_thanks: 'شكراً لثقتكم!',
    footer_sub: 'نبقى في خدمتكم لأي معلومات إضافية.',
    nif: 'المعرف الضريبي:',
    rc: 'السجل التجاري:',
    download: 'تنزيل PDF',
    downloading: 'جارٍ إنشاء الملف…',
    verify: 'التحقق بـ QR',
    close: 'إغلاق',
    status_valid: 'سارية',
    status_cancelled: 'ملغاة',
    status_replaced: 'مستبدلة',
  },
};

function fmt(amount: string, currency: string): string {
  const n = parseFloat(amount) || 0;
  try {
    return n.toLocaleString('fr-FR', { minimumFractionDigits: 0 }) + ' ' + currency;
  } catch {
    return `${n} ${currency}`;
  }
}

function fmtDate(isoStr: string | undefined, locale: InvoicePreviewLocale): string {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr.slice(0, 10);
    if (locale === 'ar') return d.toLocaleDateString('ar-TN');
    return d.toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB');
  } catch {
    return isoStr.slice(0, 10);
  }
}

// ============================================================================
// COMPOSANT PRINCIPAL
// ============================================================================

export const InvoicePreviewModal: React.FC<Props> = ({ invoice, onClose }) => {
  const { notifyToast } = useApp();
  const [locale, setLocale] = useState<InvoicePreviewLocale>('fr');
  const [downloading, setDownloading] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const t = T[locale];
  const isRtl = locale === 'ar';
  const dir = isRtl ? 'rtl' : 'ltr';

  const appBase = (window as any).__APP_BASE_URL__ || window.location.origin;
  const qrUrl = `${appBase}/verify/invoice/${invoice.qrVerificationToken}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrUrl, {
      width: 240,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0D244D', light: '#FFFFFF' },
    }).then((value) => {
      if (active) setQrDataUrl(value);
    }).catch(() => {
      if (active) setQrDataUrl('');
    });
    return () => { active = false; };
  }, [qrUrl]);

  const statusLabel = invoice.status === 'ISSUED' || invoice.status === 'PAID'
    ? t.status_valid
    : invoice.status === 'CANCELLED' ? t.status_cancelled
    : invoice.status === 'REPLACED' ? t.status_replaced
    : invoice.status;

  const statusColor = invoice.status === 'ISSUED' || invoice.status === 'PAID'
    ? 'bg-green-100 text-green-800'
    : invoice.status === 'CANCELLED' ? 'bg-red-100 text-red-800'
    : 'bg-orange-100 text-orange-800';

  const handleDownload = useCallback(async () => {
    setDownloading(true);
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.id}/pdf?locale=${locale}`, {
        credentials: 'include',
        headers: buildAuthHeaders({ Accept: 'application/pdf' }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const prefix = locale === 'fr' ? 'FACTURE' : locale === 'en' ? 'INVOICE' : 'فاتورة';
      a.href = url;
      a.download = `${prefix}-${invoice.invoiceNumber}-${locale.toUpperCase()}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      notifyToast(`PDF téléchargé : ${a.download}`, 'success');
    } catch (err) {
      notifyToast('Erreur lors du téléchargement PDF.', 'error');
    } finally {
      setDownloading(false);
    }
  }, [invoice.id, invoice.invoiceNumber, locale, notifyToast]);

  const lines = invoice.lines || [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 md:p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="relative w-full max-w-4xl max-h-[95vh] flex flex-col rounded-2xl shadow-2xl bg-white dark:bg-[#071E22]">

        {/* ===== BARRE D'OUTILS ===== */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-teal-800 bg-[#0D244D] rounded-t-2xl">
          <div className="flex items-center gap-3">
            <div className="text-white font-extrabold text-sm">{t.title}</div>
            <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${statusColor}`}>{statusLabel}</span>
            <span className="text-orange-300 font-mono text-xs">{invoice.invoiceNumber}</span>
          </div>
          <div className="flex items-center gap-2">
            {/* Sélecteur de langue */}
            <div className="flex items-center gap-1 bg-white/10 rounded-xl px-2 py-1">
              <Globe2 className="w-3.5 h-3.5 text-orange-300" />
              {(['fr', 'en', 'ar'] as InvoicePreviewLocale[]).map((l) => (
                <button
                  key={l}
                  onClick={() => setLocale(l)}
                  className={`px-2 py-0.5 rounded-lg text-xs font-bold transition-colors ${
                    locale === l ? 'bg-orange-500 text-white' : 'text-white/70 hover:text-white'
                  }`}
                >
                  {l === 'fr' ? 'FR' : l === 'en' ? 'EN' : 'ع'}
                </button>
              ))}
            </div>
            <button
              onClick={handleDownload}
              disabled={downloading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white text-xs font-bold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {downloading ? t.downloading : t.download}
            </button>
            <a
              href={qrUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold transition-colors"
              title={t.verify}
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ===== CORPS PRÉVISUALISATION (HTML fidèle au modèle PDF) ===== */}
        <div className="flex-1 overflow-y-auto p-3 md:p-4 bg-slate-100 dark:bg-[#071E22]">
          <div
            dir={dir}
            lang={locale}
            className="bg-white shadow-xl rounded-xl overflow-hidden text-xs font-sans"
            style={{ maxWidth: '794px', margin: '0 auto', minHeight: '1120px' }}
          >
            {/* EN-TÊTE */}
            <div className="flex items-stretch" style={{ background: '#0D244D', minHeight: 90 }}>
              {/* Logo */}
              <div className="flex flex-col justify-center px-5 gap-1" style={{ minWidth: 200 }}>
                <div className="flex items-center gap-2">
                  <div className="w-9 h-9 rounded-lg flex items-center justify-center font-black text-white text-sm" style={{ background: '#E85D22' }}>TL</div>
                  <div>
                    <div className="font-black text-lg" style={{ color: '#E85D22' }}>TradeLink</div>
                    <div className="text-white text-[8px] leading-tight">SaaS IMPORT-EXPORT &<br />COMMERCE INTERNATIONAL</div>
                  </div>
                </div>
              </div>
              {/* Titre + N° */}
              <div className="flex-1 flex flex-col justify-center px-6">
                <div className="font-black text-3xl text-white">{t.invoiceTitle}</div>
                <div className="font-bold text-sm mt-0.5" style={{ color: '#E85D22' }}>
                  {t.num} {invoice.invoiceNumber}
                </div>
                <div className="text-white/80 text-[9px] mt-0.5">
                  {t.date} {fmtDate(invoice.issuedAt, locale)}
                  {invoice.dueAt && ` — Échéance : ${fmtDate(invoice.dueAt, locale)}`}
                </div>
              </div>
              {/* QR code simulé */}
              <div className="flex flex-col items-center justify-center px-4 gap-1">
                <div className="bg-white p-1 rounded-sm" style={{ width: 64, height: 64 }}>
                  {qrDataUrl ? (
                    <img src={qrDataUrl} alt={t.verify} className="w-full h-full object-contain" />
                  ) : (
                    <div className="w-full h-full bg-slate-200 animate-pulse" />
                  )}
                </div>
                <div className="text-white/70 text-[7px] text-center leading-tight">{t.scan}</div>
              </div>
            </div>

            {/* BANDEAU ADRESSE */}
            {invoice.issuerAddress && (
              <div className="px-4 py-1.5 text-white text-[9px]" style={{ background: '#0D244D' }}>
                📍 {invoice.issuerAddress}
              </div>
            )}

            {/* ÉMETTEUR / DESTINATAIRE */}
            <div className="grid grid-cols-2 gap-2 p-3">
              {/* Émetteur */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-3 py-1.5 font-bold text-white text-[9px] flex items-center gap-1.5" style={{ background: '#E85D22' }}>
                  👤 {t.emetteur}
                </div>
                <div className="p-3 space-y-0.5">
                  <div className="font-black text-sm" style={{ color: '#0D244D' }}>{invoice.issuerName}</div>
                  {invoice.issuerTagline && <div className="text-slate-500 text-[9px]">{invoice.issuerTagline}</div>}
                  {invoice.issuerAddress && <div className="text-slate-600 text-[9px]">📍 {invoice.issuerAddress}</div>}
                  {invoice.issuerPhone && <div className="text-slate-600 text-[9px]">📞 {invoice.issuerPhone}</div>}
                  {invoice.issuerEmail && <div className="text-slate-600 text-[9px]">✉ {invoice.issuerEmail}</div>}
                  {invoice.issuerWebsite && <div className="text-slate-600 text-[9px]">🌐 {invoice.issuerWebsite}</div>}
                  {invoice.issuerNif && <div className="text-slate-600 text-[9px]">{t.nif} {invoice.issuerNif}</div>}
                  {invoice.issuerRc && <div className="text-slate-600 text-[9px]">{t.rc} {invoice.issuerRc}</div>}
                </div>
              </div>
              {/* Destinataire */}
              <div className="rounded-lg overflow-hidden" style={{ background: '#FFF5EE', border: '1px solid #E85D22' }}>
                <div className="px-3 py-1.5 font-bold text-white text-[9px] flex items-center gap-1.5" style={{ background: '#E85D22' }}>
                  👤 {t.destinataire}
                </div>
                <div className="p-3 space-y-0.5">
                  <div className="font-black text-sm" style={{ color: '#0D244D' }}>{invoice.recipientName}</div>
                  {invoice.recipientAddress && <div className="text-slate-600 text-[9px]">📍 {invoice.recipientAddress}</div>}
                  {invoice.recipientPhone && <div className="text-slate-600 text-[9px]">📞 {invoice.recipientPhone}</div>}
                  {invoice.recipientEmail && <div className="text-slate-600 text-[9px]">✉ {invoice.recipientEmail}</div>}
                  {invoice.recipientNif && <div className="text-slate-600 text-[9px]">{t.nif} {invoice.recipientNif}</div>}
                </div>
              </div>
            </div>

            {/* RÉFÉRENCES COMMERCIALES */}
            {(invoice.orderNumber || invoice.orderDate || invoice.deliveryNoteNumber || invoice.transactionRef) && (
              <div className="grid grid-cols-3 gap-0 mx-3 mb-2 border border-slate-200 rounded-lg overflow-hidden">
                {[
                  { label: t.bc_num, val: invoice.orderNumber },
                  { label: t.bc_date, val: fmtDate(invoice.orderDate, locale) },
                  { label: invoice.deliveryNoteNumber ? t.bl : t.tx_ref, val: invoice.deliveryNoteNumber || invoice.transactionRef },
                ].map((col, i) => (
                  <div key={i} className={`p-2 ${i < 2 ? 'border-r border-slate-200' : ''}`}>
                    <div className="text-slate-500 text-[8px] font-bold uppercase">{col.label}</div>
                    <div className="font-mono text-[9px] text-slate-800 mt-0.5">{col.val || '—'}</div>
                  </div>
                ))}
              </div>
            )}

            {/* TABLEAU DES ARTICLES */}
            <div className="mx-3 mb-2 rounded-lg overflow-hidden border border-slate-200">
              <table className="w-full text-[9px]">
                <thead>
                  <tr className="text-white font-bold" style={{ background: '#0D244D' }}>
                    <th className="p-2 text-center w-6">{t.col_num}</th>
                    <th className="p-2 text-left">{t.col_design}</th>
                    <th className="p-2 text-center w-10">{t.col_qty}</th>
                    <th className="p-2 text-right w-20">{t.col_pu}</th>
                    <th className="p-2 text-right w-20">{t.col_tva}</th>
                    <th className="p-2 text-right w-24 font-black">{t.col_ttc}</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, idx) => (
                    <tr key={idx} className={idx % 2 === 1 ? 'bg-slate-50' : 'bg-white'}>
                      <td className="p-2 text-center text-slate-600">{line.num}</td>
                      <td className="p-2 text-slate-800">{line.designation}</td>
                      <td className="p-2 text-center text-slate-800">{line.quantity}{line.unit ? ` ${line.unit}` : ''}</td>
                      <td className="p-2 text-right text-slate-800">{fmt(line.priceHt, line.currency)}</td>
                      <td className="p-2 text-right text-slate-800">{fmt(line.taxAmount, line.currency)}</td>
                      <td className="p-2 text-right font-bold" style={{ color: '#0D244D' }}>{fmt(line.totalTtc, line.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* MONTANT EN LETTRES + TOTAUX */}
            <div className="grid mx-3 mb-2" style={{ gridTemplateColumns: '52% 46%', gap: '2%' }}>
              {/* Montant en lettres */}
              <div className="rounded-lg p-3 text-white" style={{ background: '#0D244D' }}>
                <div className="font-bold text-[8px] mb-1" style={{ color: '#E85D22' }}>{t.arrested}</div>
                <div className="font-bold text-[9px] leading-tight">
                  {invoice.amountInWords?.[locale] || '—'}
                </div>
                <div className="mt-1.5 font-black text-xs" style={{ color: '#E85D22' }}>
                  {invoice.amountInWords?.[locale] ? `(${fmt(invoice.totalTtc, invoice.currency)})` : '—'}
                </div>
              </div>
              {/* Totaux */}
              <div className="rounded-lg overflow-hidden border" style={{ borderColor: '#E85D22' }}>
                <div className="p-2 space-y-1" style={{ background: '#FFF5EE' }}>
                  <div className="flex justify-between text-[9px]">
                    <span className="text-slate-600">{t.total_ht}</span>
                    <span className="font-semibold text-slate-800">{fmt(invoice.totalHt, invoice.currency)}</span>
                  </div>
                  <div className="flex justify-between text-[9px]">
                    <span className="text-slate-600">{t.total_tva}</span>
                    <span className="font-semibold text-slate-800">{fmt(invoice.totalTax, invoice.currency)}</span>
                  </div>
                </div>
                <div className="flex justify-between items-center px-3 py-2 font-black text-white text-xs" style={{ background: '#E85D22' }}>
                  <span>{t.total_ttc}</span>
                  <span>{fmt(invoice.totalTtc, invoice.currency)}</span>
                </div>
              </div>
            </div>

            {/* CONDITIONS PAIEMENT + BANQUE + CACHET */}
            <div className="grid mx-3 mb-3" style={{ gridTemplateColumns: '33% 33% 32%', gap: '1%' }}>
              {/* Conditions */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-2 py-1 font-bold text-white text-[8px]" style={{ background: '#0D244D' }}>{t.pmt_title}</div>
                <div className="p-2 text-[9px] text-slate-600">
                  {invoice.paymentTerms?.[locale] || '—'}
                </div>
              </div>
              {/* Banque */}
              {invoice.bankInfo && (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <div className="px-2 py-1 font-bold text-white text-[8px]" style={{ background: '#0D244D' }}>{t.bank_title}</div>
                  <div className="p-2 space-y-0.5 text-[8px] text-slate-600">
                    {invoice.bankInfo.bankName && <div>Banque : {invoice.bankInfo.bankName}</div>}
                    {invoice.bankInfo.rib && <div>RIB : {invoice.bankInfo.rib}</div>}
                    {invoice.bankInfo.iban && <div>IBAN : {invoice.bankInfo.iban}</div>}
                    {invoice.bankInfo.swift && <div>SWIFT : {invoice.bankInfo.swift}</div>}
                  </div>
                </div>
              )}
              {/* Cachet */}
              <div className="border rounded-lg flex flex-col items-center justify-center gap-1 p-2" style={{ borderColor: '#E85D22' }}>
                <div className="w-14 h-14 rounded-full border-4 flex items-center justify-center" style={{ borderColor: '#E85D22' }}>
                  <div className="text-center leading-tight">
                    <div className="font-black text-[7px]" style={{ color: '#0D244D' }}>TRADE</div>
                    <div className="font-black text-[7px]" style={{ color: '#E85D22' }}>LINK</div>
                  </div>
                </div>
                <div className="text-[7px] text-slate-500">{t.stamp}</div>
              </div>
            </div>

            {/* FOOTER */}
            <div className="text-center py-2 border-t border-slate-200">
              <div className="font-black text-sm mb-0.5" style={{ color: '#E85D22' }}>{t.footer_thanks}</div>
              <div className="text-[8px] text-slate-500">{t.footer_sub}</div>
            </div>

            {/* URL DE VÉRIFICATION */}
            <div className="bg-slate-50 px-3 py-1.5 text-center border-t border-slate-100">
              <span className="text-slate-400 text-[7px]">
                QR : <span className="font-mono text-slate-500">{qrUrl.slice(0, 70)}{qrUrl.length > 70 ? '…' : ''}</span>
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
