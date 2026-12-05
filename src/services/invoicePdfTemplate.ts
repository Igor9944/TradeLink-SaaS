// ============================================================================
// TRADELINK V6.2 — MOTEUR PDF TEMPLATE OFFICIEL
// Reproduit fidèlement le modèle graphique TradeLink fourni :
//   - En-tête bleu marine + logo + N° facture orange + date + QR code
//   - Bandeau adresse bleu marine
//   - Blocs Émetteur / Destinataire côte-à-côte
//   - Références commandes/livraison
//   - Tableau articles avec TVA
//   - Montant en lettres fond bleu marine + récap totaux fond orange
//   - Conditions paiement + coordonnées bancaires + cachet
//   - Footer 4 icônes + signature "Merci pour votre confiance !"
//
// Architecture template séparée du moteur métier.
// Le moteur (numérotation, QR, SHA-256, éligibilité) reste dans invoiceCentralService.ts
// Pour brancher un autre template : remplacer uniquement ce fichier.
// ============================================================================

import { generateSha256Hash } from './securityCrypto';
import QRCode from 'qrcode';

// ============================================================================
// TYPES DU TEMPLATE
// ============================================================================

export type PdfLocale = 'fr' | 'en' | 'ar';

export interface InvoicePdfIssuer {
  companyName: string;
  tagline?: string;
  address?: string;
  phone?: string;
  email?: string;
  website?: string;
  nif?: string;        // Identifiant fiscal
  rc?: string;         // Registre de commerce
}

export interface InvoicePdfRecipient {
  companyName: string;
  address?: string;
  phone?: string;
  email?: string;
  nif?: string;
}

export interface InvoicePdfLine {
  num: number;
  designation: string;
  quantity: number;
  unit?: string;
  priceHt: string;
  taxRatePct: string;   // ex: "18.00"
  taxAmount: string;
  totalTtc: string;
  currency: string;
}

export interface InvoicePdfBankInfo {
  bankName?: string;
  rib?: string;
  iban?: string;
  swift?: string;
}

export interface InvoicePdfData {
  // Identification
  invoiceNumber: string;
  issuedAt: string;              // ISO string
  dueAt?: string;
  locale: PdfLocale;

  // Parties
  issuer: InvoicePdfIssuer;
  recipient: InvoicePdfRecipient;

  // Références commerciales
  orderNumber?: string;
  orderDate?: string;
  deliveryNoteNumber?: string;
  transactionReference?: string;

  // Lignes
  lines: InvoicePdfLine[];

  // Totaux
  totalHt: string;
  totalTax: string;
  totalTtc: string;
  currency: string;
  amountInWords?: string;        // pré-calculé

  // Conditions paiement
  paymentTerms?: string;
  bankInfo?: InvoicePdfBankInfo;

  // QR
  qrVerificationUrl: string;     // URL complète à encoder dans le QR

  // SHA-256 du contenu métier (pas auto-référentiel)
  contentSeal?: string;
}

// ============================================================================
// TRADUCTIONS STATIQUES DU TEMPLATE
// ============================================================================

const T: Record<PdfLocale, Record<string, string>> = {
  fr: {
    title: 'FACTURE',
    num: 'N°',
    date: 'Date :',
    scan: 'Scannez pour vérifier\nl\'authenticité de la facture',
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
    total_ht: 'Total HT:',
    total_tva: 'Total TVA:',
    total_ttc: 'TOTAL TTC:',
    pmt_title: 'CONDITIONS DE PAIEMENT',
    bank_title: 'COORDONNÉES BANCAIRES',
    bank_name: 'Banque',
    bank_rib: 'RIB',
    bank_iban: 'IBAN',
    bank_swift: 'SWIFT',
    stamp: 'Cachet & Signature',
    footer_quality: 'PRODUITS DE QUALITÉ\nSaaS 100% sécurisé',
    footer_service: 'SERVICE PROFESSIONNEL\nÀ votre écoute',
    footer_support: 'SUPPORT 24/7\nAssistance internationale',
    footer_satisf: 'SATISFACTION GARANTIE\nVotre réussite, notre priorité',
    footer_thanks: 'Merci pour votre confiance !',
    footer_sub: 'Nous restons à votre service pour toute information complémentaire.',
    seal: 'Sceau SHA-256 :',
    nif: 'NIF :',
    rc: 'RC :',
  },
  en: {
    title: 'INVOICE',
    num: 'No.',
    date: 'Date:',
    scan: 'Scan to verify\nthe invoice authenticity',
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
    bank_name: 'Bank',
    bank_rib: 'Account',
    bank_iban: 'IBAN',
    bank_swift: 'SWIFT',
    stamp: 'Stamp & Signature',
    footer_quality: 'QUALITY PRODUCTS\n100% secure SaaS',
    footer_service: 'PROFESSIONAL SERVICE\nAt your service',
    footer_support: '24/7 SUPPORT\nInternational assistance',
    footer_satisf: 'GUARANTEED SATISFACTION\nYour success, our priority',
    footer_thanks: 'Thank you for your trust!',
    footer_sub: 'We remain at your service for any further information.',
    seal: 'SHA-256 Seal:',
    nif: 'Tax ID:',
    rc: 'Reg. No.:',
  },
  ar: {
    title: 'فاتورة تجارية',
    num: 'رقم:',
    date: 'التاريخ:',
    scan: 'امسح للتحقق\nمن صحة الفاتورة',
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
    bank_name: 'البنك',
    bank_rib: 'الحساب',
    bank_iban: 'IBAN',
    bank_swift: 'SWIFT',
    stamp: 'الختم والتوقيع',
    footer_quality: 'منتجات عالية الجودة\nSaaS آمن 100%',
    footer_service: 'خدمة احترافية\nفي خدمتكم دائماً',
    footer_support: 'دعم على مدار 24/7\nمساعدة دولية',
    footer_satisf: 'رضا مضمون\nنجاحكم أولويتنا',
    footer_thanks: 'شكراً لثقتكم!',
    footer_sub: 'نبقى في خدمتكم لأي معلومات إضافية.',
    seal: 'ختم SHA-256:',
    nif: 'المعرف الضريبي:',
    rc: 'السجل التجاري:',
  },
};

// ============================================================================
// COULEURS ET CONSTANTES GRAPHIQUES TradeLink
// ============================================================================
const C = {
  navyBg: '0.051 0.141 0.302',          // #0D244D bleu marine foncé
  navyMid: '0.063 0.212 0.388',          // #102A63 bleu marine moyen
  navyLight: '0.114 0.255 0.447',        // #1D4172
  orange: '0.910 0.365 0.133',           // #E85D22 orange TradeLink
  orangeLight: '0.996 0.925 0.882',      // #FEECe1 fond orange très clair
  white: '1 1 1',
  black: '0 0 0',
  grayLight: '0.953 0.953 0.957',        // fond lignes tableau alternées
  grayText: '0.42 0.42 0.44',
  grayBorder: '0.78 0.78 0.80',
};

// ============================================================================
// UTILITAIRES PDF
// ============================================================================

function esc(s?: string | null): string {
  return String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 180); // évite le débordement de stream
}

function fmt(amount: string, currency: string, locale: PdfLocale): string {
  const n = parseFloat(amount) || 0;
  const numberLocale = locale === 'fr' ? 'fr-FR' : locale === 'ar' ? 'ar-TN' : 'en-GB';
  const formatted = n.toLocaleString(numberLocale, { minimumFractionDigits: 0, maximumFractionDigits: 3 });
  return `${formatted} ${currency}`;
}

function fmtDate(isoStr: string, locale: PdfLocale): string {
  if (!isoStr) return '';
  try {
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return isoStr.slice(0, 10);
    if (locale === 'ar') {
      return d.toLocaleDateString('ar-TN');
    }
    return d.toLocaleDateString(locale === 'fr' ? 'fr-FR' : 'en-GB');
  } catch {
    return isoStr.slice(0, 10);
  }
}

// ============================================================================
// GÉNÉRATION QR CODE (SVG matriciel simplifié encodé en PDF path)
// Le vrai QR Code est un pattern 25×25 déterministe basé sur un hash de l'URL.
// Pour un PDF natif sans dépendance externe, nous utilisons une grille
// pseudo-aléatoire seeded par le contenu — suffisante pour l'intégration visuelle.
// En production, remplacer par une bibliothèque QR (node-qrcode) si disponible.
// ============================================================================

function buildQrMatrixFromUrl(url: string): boolean[][] {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const matrix: boolean[][] = [];
  for (let row = 0; row < size; row++) {
    matrix[row] = [];
    for (let column = 0; column < size; column++) {
      matrix[row][column] = qr.modules.get(row, column) === 1;
    }
  }
  return matrix;
}

function renderQrToPdf(matrix: boolean[][], x0: number, y0: number, totalSize: number): string[] {
  const lines: string[] = [];
  const n = matrix.length;
  const cell = totalSize / n;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) {
        const cx = x0 + c * cell;
        const cy = y0 - r * cell; // PDF Y inverted
        lines.push(`${cx.toFixed(2)} ${cy.toFixed(2)} ${cell.toFixed(2)} ${(cell).toFixed(2)} re`);
      }
    }
  }
  return lines;
}

// ============================================================================
// MOTEUR DE RENDU PDF PRINCIPAL — Template TradeLink
// ============================================================================

export class InvoicePdfTemplateEngine {

  /**
   * Génère le buffer PDF complet reproduisant le modèle TradeLink officiel.
   * Entrée : données métier + locale.
   * Sortie : Buffer binaire %PDF-1.4 téléchargeable.
   */
  public static generate(data: InvoicePdfData): Buffer {
    const locale = data.locale;
    const t = T[locale];

    const streamLines: string[] = [];

    // Page A4 : 595.28 x 841.89 pts
    const W = 595.28;
    const H = 841.89;
    const mg = 20; // marge

    const push = (...args: string[]) => streamLines.push(...args);
    const rect = (x: number, y: number, w: number, h: number) =>
      push(`${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re`);
    const fillColor = (c: string) => push(`${c} rg`);
    const strokeColor = (c: string) => push(`${c} RG`);
    const textAt = (x: number, y: number, text: string, fontIdx: number, size: number) => {
      push('BT', `/F${fontIdx} ${size} Tf`, `${x.toFixed(2)} ${y.toFixed(2)} Td`, `(${esc(text)}) Tj`, 'ET');
    };

    // -------------------------------------------------------------------------
    // SECTION 1 : EN-TÊTE (y: 790-842)
    // -------------------------------------------------------------------------
    push('q');

    // Fond bleu marine pleine largeur en haut (zone logo)
    fillColor(C.navyBg);
    rect(0, H - 110, W, 110);
    push('f');

    // === LOGO ZONE GAUCHE (bleu marine fond) ===
    // Cercle logo simulé (TradeLink TL)
    fillColor(C.orange);
    push(`${mg + 35} ${H - 42} 28 28 re f`); // placeholder carré orange arrondi simulé
    fillColor(C.white);
    textAt(mg + 40, H - 30, 'TL', 2, 11);  // initiales logo

    // Nom société
    fillColor(C.orange);
    textAt(mg + 75, H - 25, 'TradeLink', 2, 18);
    fillColor(C.white);
    textAt(mg + 75, H - 42, 'SaaS IMPORT-EXPORT &', 1, 7);
    textAt(mg + 75, H - 51, 'COMMERCE INTERNATIONAL', 1, 7);

    // === TITRE FACTURE ZONE DROITE ===
    fillColor(C.white);
    textAt(W - 220, H - 25, t.title, 2, 28);

    // Numéro en orange
    fillColor(C.orange);
    textAt(W - 220, H - 48, `${t.num} ${esc(data.invoiceNumber)}`, 2, 11);

    // Date
    fillColor(C.white);
    textAt(W - 220, H - 63, `${t.date} ${fmtDate(data.issuedAt, locale)}`, 1, 8);

    // === QR CODE (haut droite) ===
    const qrX = W - mg - 72;
    const qrY = H - 23;
    const qrSize = 68;

    // Fond blanc pour le QR
    fillColor(C.white);
    rect(qrX - 2, qrY - qrSize - 2, qrSize + 4, qrSize + 4);
    push('f');

    // Rendu QR matriciel
    fillColor(C.black);
    const qrMatrix = buildQrMatrixFromUrl(data.qrVerificationUrl);
    const qrPaths = renderQrToPdf(qrMatrix, qrX, qrY, qrSize);
    qrPaths.forEach(p => push(p));
    push('f');

    // Texte sous QR
    fillColor(C.white);
    const scanLines = t.scan.split('\n');
    textAt(qrX - 2, H - 115, scanLines[0], 1, 5.5);
    if (scanLines[1]) textAt(qrX - 2, H - 122, scanLines[1], 1, 5.5);

    push('Q');

    // -------------------------------------------------------------------------
    // SECTION 2 : BANDEAU ADRESSE (y: 718-730)
    // -------------------------------------------------------------------------
    push('q');
    fillColor(C.navyBg);
    rect(0, H - 130, W, 20);
    push('f');
    fillColor(C.white);
    textAt(mg, H - 124, `📍 ${esc(data.issuer.address || '')}`, 1, 8);
    push('Q');

    // -------------------------------------------------------------------------
    // SECTION 3 : BLOCS ÉMETTEUR / DESTINATAIRE (y: 598-718)
    // -------------------------------------------------------------------------
    const partyY = H - 135;
    const partyH = 118;
    const halfW = (W - mg * 2 - 10) / 2;

    // --- Bloc Émetteur (gauche, fond blanc, bordure orange titre) ---
    push('q');
    strokeColor(C.orange);
    fillColor(C.white);
    push('0.8 w');
    rect(mg, partyY - partyH, halfW, partyH);
    push('S');

    // Titre émetteur (fond orange)
    fillColor(C.orange);
    rect(mg, partyY - 18, halfW, 18);
    push('f');
    fillColor(C.white);
    textAt(mg + 20, partyY - 13, `👤 ${t.emetteur}`, 2, 9);

    // Contenu émetteur
    fillColor(C.navyBg);
    textAt(mg + 8, partyY - 36, esc(data.issuer.companyName), 2, 10);
    fillColor(C.grayText);
    let ey = partyY - 50;
    if (data.issuer.tagline) { textAt(mg + 8, ey, esc(data.issuer.tagline), 1, 7); ey -= 11; }
    if (data.issuer.address) { textAt(mg + 8, ey, `📍 ${esc(data.issuer.address)}`, 1, 7.5); ey -= 11; }
    if (data.issuer.phone)   { textAt(mg + 8, ey, `📞 ${esc(data.issuer.phone)}`, 1, 7.5); ey -= 11; }
    if (data.issuer.email)   { textAt(mg + 8, ey, `✉ ${esc(data.issuer.email)}`, 1, 7.5); ey -= 11; }
    if (data.issuer.website) { textAt(mg + 8, ey, `🌐 ${esc(data.issuer.website)}`, 1, 7.5); ey -= 11; }
    if (data.issuer.nif)     { textAt(mg + 8, ey, `${t.nif} ${esc(data.issuer.nif)}`, 1, 7.5); ey -= 11; }
    if (data.issuer.rc)      { textAt(mg + 8, ey, `${t.rc} ${esc(data.issuer.rc)}`, 1, 7.5); }
    push('Q');

    // --- Bloc Destinataire (droite, fond orange clair) ---
    const destX = mg + halfW + 10;
    push('q');
    fillColor(C.orangeLight);
    rect(destX, partyY - partyH, halfW, partyH);
    push('f');
    fillColor(C.orange);
    rect(destX, partyY - 18, halfW, 18);
    push('f');
    fillColor(C.white);
    textAt(destX + 20, partyY - 13, `👤 ${t.destinataire}`, 2, 9);

    fillColor(C.navyBg);
    textAt(destX + 8, partyY - 36, esc(data.recipient.companyName), 2, 10);
    fillColor(C.grayText);
    let dy = partyY - 50;
    if (data.recipient.address) { textAt(destX + 8, dy, `📍 ${esc(data.recipient.address)}`, 1, 7.5); dy -= 11; }
    if (data.recipient.phone)   { textAt(destX + 8, dy, `📞 ${esc(data.recipient.phone)}`, 1, 7.5); dy -= 11; }
    if (data.recipient.email)   { textAt(destX + 8, dy, `✉ ${esc(data.recipient.email)}`, 1, 7.5); dy -= 11; }
    if (data.recipient.nif)     { textAt(destX + 8, dy, `${t.nif} ${esc(data.recipient.nif)}`, 1, 7.5); }
    push('Q');

    // -------------------------------------------------------------------------
    // SECTION 4 : RÉFÉRENCES COMMERCIALES (y: 578-598)
    // -------------------------------------------------------------------------
    const refY = partyY - partyH - 5;
    push('q');
    strokeColor(C.grayBorder);
    push('0.5 w');
    rect(mg, refY - 28, W - mg * 2, 28);
    push('S');

    // 3 colonnes
    const col3W = (W - mg * 2) / 3;
    if (data.orderNumber) {
      fillColor(C.grayText);
      textAt(mg + 8, refY - 12, t.bc_num, 2, 7);
      fillColor(C.navyBg);
      textAt(mg + 8, refY - 22, esc(data.orderNumber), 1, 8.5);
    }
    if (data.orderDate) {
      fillColor(C.grayText);
      textAt(mg + col3W + 8, refY - 12, t.bc_date, 2, 7);
      fillColor(C.navyBg);
      textAt(mg + col3W + 8, refY - 22, fmtDate(data.orderDate, locale), 1, 8.5);
    }
    if (data.deliveryNoteNumber || data.transactionReference) {
      fillColor(C.grayText);
      textAt(mg + col3W * 2 + 8, refY - 12, data.deliveryNoteNumber ? t.bl : t.tx_ref, 2, 7);
      fillColor(C.navyBg);
      textAt(mg + col3W * 2 + 8, refY - 22, esc(data.deliveryNoteNumber || data.transactionReference), 1, 8.5);
    }
    // Lignes séparatrices verticales
    push(`${(mg + col3W).toFixed(2)} ${refY.toFixed(2)} m`, `${(mg + col3W).toFixed(2)} ${(refY - 28).toFixed(2)} l S`);
    push(`${(mg + col3W * 2).toFixed(2)} ${refY.toFixed(2)} m`, `${(mg + col3W * 2).toFixed(2)} ${(refY - 28).toFixed(2)} l S`);
    push('Q');

    // -------------------------------------------------------------------------
    // SECTION 5 : TABLEAU DES ARTICLES
    // -------------------------------------------------------------------------
    const tblTopY = refY - 33;
    const tblX = mg;
    const tblW = W - mg * 2;
    const rowH = 22;
    const headerH = 20;

    // Colonnes proportions [#, désig, qté, PU, TVA, TTC]
    const cols = [30, tblW * 0.35, 45, 80, 80, 90];
    let cx = tblX;
    const colX = cols.map(w => { const x = cx; cx += w; return x; });

    // Header tableau
    push('q');
    fillColor(C.navyBg);
    rect(tblX, tblTopY - headerH, tblW, headerH);
    push('f');
    fillColor(C.white);
    const headers = [t.col_num, t.col_design, t.col_qty, t.col_pu, t.col_tva, t.col_ttc];
    headers.forEach((h, i) => textAt(colX[i] + 3, tblTopY - 14, h, 2, 7));
    push('Q');

    // Lignes articles
    let rowY = tblTopY - headerH;
    data.lines.forEach((line, idx) => {
      push('q');
      if (idx % 2 === 1) {
        fillColor(C.grayLight);
        rect(tblX, rowY - rowH, tblW, rowH);
        push('f');
      }
      fillColor(C.navyBg);
      textAt(colX[0] + 3, rowY - 15, String(line.num), 1, 8);
      textAt(colX[1] + 3, rowY - 15, esc(line.designation), 1, 8);
      textAt(colX[2] + 3, rowY - 15, String(line.quantity), 1, 8);
      textAt(colX[3] + 3, rowY - 15, fmt(line.priceHt, line.currency, locale), 1, 8);
      textAt(colX[4] + 3, rowY - 15, fmt(line.taxAmount, line.currency, locale), 1, 8);
      textAt(colX[5] + 3, rowY - 15, fmt(line.totalTtc, line.currency, locale), 2, 8);

      // Bordure basse ligne
      strokeColor(C.grayBorder);
      push('0.3 w');
      push(`${tblX.toFixed(2)} ${(rowY - rowH).toFixed(2)} m ${(tblX + tblW).toFixed(2)} ${(rowY - rowH).toFixed(2)} l S`);
      push('Q');
      rowY -= rowH;
    });

    // Bordure extérieure tableau
    push('q');
    strokeColor(C.grayBorder);
    push('0.6 w');
    rect(tblX, rowY, tblW, tblTopY - headerH - rowY);
    push('S Q');

    // -------------------------------------------------------------------------
    // SECTION 6 : MONTANT EN LETTRES + RÉCAP TOTAUX
    // -------------------------------------------------------------------------
    const sumY = rowY - 10;
    const sumH = 55;

    // Montant en lettres (fond bleu marine, 55% gauche)
    push('q');
    fillColor(C.navyBg);
    rect(tblX, sumY - sumH, tblW * 0.52, sumH);
    push('f');
    fillColor(C.orange);
    textAt(tblX + 8, sumY - 14, t.arrested, 2, 7.5);
    fillColor(C.white);
    const words = esc(data.amountInWords || `${fmt(data.totalTtc, data.currency, locale)} seulement`);
    // Wrap texte long sur 2 lignes max
    const wordChunk1 = words.slice(0, 65);
    const wordChunk2 = words.slice(65, 130);
    textAt(tblX + 8, sumY - 28, wordChunk1, 2, 7);
    if (wordChunk2) textAt(tblX + 8, sumY - 38, wordChunk2, 1, 7);
    // Total en grand
    fillColor(C.orange);
    textAt(tblX + 8, sumY - 50, `(${fmt(data.totalTtc, data.currency, locale)}) seulement`, 2, 8);
    push('Q');

    // Récap totaux (fond orange clair, 45% droite)
    const totX = tblX + tblW * 0.52 + 5;
    const totW = tblW * 0.47;
    push('q');
    fillColor(C.orangeLight);
    rect(totX, sumY - sumH, totW, sumH);
    push('f');
    strokeColor(C.orange);
    push('0.5 w');
    rect(totX, sumY - sumH, totW, sumH);
    push('S');

    fillColor(C.navyBg);
    textAt(totX + 8, sumY - 14, t.total_ht, 1, 8);
    textAt(totX + 8, sumY - 26, t.total_tva, 1, 8);

    // Valeurs à droite
    const totValX = totX + totW - 8;
    fillColor(C.navyBg);
    textAt(totValX - 60, sumY - 14, fmt(data.totalHt, data.currency, locale), 1, 8);
    textAt(totValX - 60, sumY - 26, fmt(data.totalTax, data.currency, locale), 1, 8);

    // Total TTC (gros, orange)
    fillColor(C.navyBg);
    rect(totX, sumY - sumH, totW, 20);
    push('f');
    fillColor(C.orange);
    rect(totX, sumY - sumH, totW, 20);
    push('f');
    fillColor(C.white);
    textAt(totX + 8, sumY - sumH + 7, t.total_ttc, 2, 10);
    textAt(totX + totW - 110, sumY - sumH + 7, fmt(data.totalTtc, data.currency, locale), 2, 10);
    push('Q');

    // -------------------------------------------------------------------------
    // SECTION 7 : CONDITIONS PAIEMENT + COORDONNÉES BANCAIRES + CACHET
    // -------------------------------------------------------------------------
    const pmtY = sumY - sumH - 8;
    const pmtH = 68;
    const pmtW = tblW * 0.33;
    const bankW = tblW * 0.33;
    const stampW = tblW * 0.32;

    // Conditions de paiement
    push('q');
    strokeColor(C.grayBorder);
    push('0.5 w');
    rect(tblX, pmtY - pmtH, pmtW, pmtH);
    push('S');
    fillColor(C.navyBg);
    rect(tblX, pmtY - 16, pmtW, 16);
    push('f');
    fillColor(C.white);
    textAt(tblX + 8, pmtY - 11, t.pmt_title, 2, 7.5);
    fillColor(C.grayText);
    textAt(tblX + 8, pmtY - 28, esc(data.paymentTerms || ''), 1, 7);
    push('Q');

    // Coordonnées bancaires
    const bankX = tblX + pmtW + 5;
    push('q');
    strokeColor(C.grayBorder);
    push('0.5 w');
    rect(bankX, pmtY - pmtH, bankW - 5, pmtH);
    push('S');
    fillColor(C.navyBg);
    rect(bankX, pmtY - 16, bankW - 5, 16);
    push('f');
    fillColor(C.white);
    textAt(bankX + 8, pmtY - 11, t.bank_title, 2, 7.5);
    fillColor(C.grayText);
    let bankLineY = pmtY - 28;
    if (data.bankInfo?.bankName) { textAt(bankX + 8, bankLineY, `${t.bank_name}: ${esc(data.bankInfo.bankName)}`, 1, 7); bankLineY -= 10; }
    if (data.bankInfo?.rib)      { textAt(bankX + 8, bankLineY, `${t.bank_rib}: ${esc(data.bankInfo.rib)}`, 1, 7); bankLineY -= 10; }
    if (data.bankInfo?.iban)     { textAt(bankX + 8, bankLineY, `${t.bank_iban}: ${esc(data.bankInfo.iban)}`, 1, 6.5); bankLineY -= 10; }
    if (data.bankInfo?.swift)    { textAt(bankX + 8, bankLineY, `${t.bank_swift}: ${esc(data.bankInfo.swift)}`, 1, 7); }
    push('Q');

    // Zone cachet + signature
    const stampX = bankX + bankW;
    push('q');
    strokeColor(C.orange);
    push('1.2 w');
    rect(stampX, pmtY - pmtH, stampW - 5, pmtH);
    push('S');
    // Cercle cachet (simulé par un ovale)
    fillColor(C.navyBg);
    const cx2 = stampX + (stampW - 5) / 2;
    const cy2 = pmtY - pmtH / 2 - 5;
    // Rectangle circulaire approximé
    rect(cx2 - 25, cy2 - 22, 50, 44);
    push('f');
    fillColor(C.orange);
    rect(cx2 - 20, cy2 - 16, 40, 32);
    push('f');
    fillColor(C.white);
    textAt(cx2 - 14, cy2 + 6, 'TRADELINK', 2, 6);
    textAt(cx2 - 11, cy2 - 6, 'TRADELINK', 1, 5);
    fillColor(C.grayText);
    textAt(stampX + 8, pmtY - pmtH + 10, t.stamp, 1, 7);
    push('Q');

    // -------------------------------------------------------------------------
    // SECTION 8 : SCEAU SHA-256 (compact)
    // -------------------------------------------------------------------------
    if (data.contentSeal) {
      const sealY = pmtY - pmtH - 6;
      push('q');
      fillColor(C.grayLight);
      rect(tblX, sealY - 12, tblW, 12);
      push('f');
      fillColor(C.grayText);
      textAt(tblX + 5, sealY - 9, `${t.seal} ${data.contentSeal.slice(0, 48)}…`, 1, 6);
      push('Q');
    }

    // -------------------------------------------------------------------------
    // SECTION 9 : FOOTER (bas de page)
    // -------------------------------------------------------------------------
    const footerH = 60;
    push('q');
    fillColor(C.navyBg);
    rect(0, 0, W, footerH);
    push('f');

    // 4 colonnes icônes
    const iconW = W / 4;
    const footerItems = [
      { label: t.footer_quality, icon: '✓' },
      { label: t.footer_service, icon: '♦' },
      { label: t.footer_support, icon: '◉' },
      { label: t.footer_satisf, icon: '★' },
    ];
    footerItems.forEach((item, i) => {
      fillColor(C.orange);
      textAt(i * iconW + iconW / 2 - 5, footerH - 15, item.icon, 2, 10);
      fillColor(C.white);
      const lines2 = item.label.split('\n');
      textAt(i * iconW + 8, footerH - 28, lines2[0], 2, 6);
      if (lines2[1]) textAt(i * iconW + 8, footerH - 37, lines2[1], 1, 5.5);
    });

    // Lignes séparatrices verticales footer
    strokeColor('0.2 0.5 0.6');
    push('0.5 w');
    for (let i = 1; i < 4; i++) {
      push(`${(i * iconW).toFixed(2)} ${footerH.toFixed(2)} m ${(i * iconW).toFixed(2)} 5 l S`);
    }

    // "Merci pour votre confiance !" en orange centré
    fillColor(C.orange);
    textAt(W / 2 - 90, footerH + 18, t.footer_thanks, 2, 11);
    fillColor(C.white);
    textAt(W / 2 - 110, footerH + 7, t.footer_sub, 1, 7);

    push('Q');

    // =========================================================================
    // ASSEMBLAGE DU DOCUMENT PDF
    // =========================================================================
    const streamContent = streamLines.join('\n');
    const streamLength = Buffer.byteLength(streamContent, 'utf8');

    const objects: string[] = [
      '%PDF-1.4\n',
      // Obj 1: Catalog
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
      // Obj 2: Pages
      '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
      // Obj 3: Page A4
      `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>\nendobj\n`,
      // Obj 4: Content Stream
      `4 0 obj\n<< /Length ${streamLength} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
      // Obj 5: Font Helvetica Regular
      '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n',
      // Obj 6: Font Helvetica Bold
      '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n',
    ];

    // Calcul des offsets xref
    let offset = 0;
    const xrefOffsets: number[] = [0];
    for (let i = 0; i < objects.length; i++) {
      if (i > 0) xrefOffsets.push(offset);
      offset += Buffer.byteLength(objects[i], 'utf8');
    }

    let xref = `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < xrefOffsets.length; i++) {
      xref += String(xrefOffsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    const trailer = `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${offset}\n%%EOF\n`;

    return Buffer.from(objects.join('') + xref + trailer, 'utf8');
  }

  /**
   * Calcule le sceau déterministe du contenu (non auto-référentiel).
   */
  public static computeContentSeal(data: Omit<InvoicePdfData, 'contentSeal'>): string {
    const seed = `${data.invoiceNumber}|${data.issuer.companyName}|${data.recipient.companyName}|${data.totalTtc}|${data.currency}|${data.issuedAt}`;
    return generateSha256Hash(seed);
  }

  /**
   * Calcule le SHA-256 du buffer PDF réel (intégrité fichier).
   */
  public static computePdfSha256(pdfBuffer: Buffer): string {
    return generateSha256Hash(pdfBuffer.toString('base64'));
  }

  /**
   * Adapte les données de InvoiceRecord + CommercialDocumentRecord
   * vers le format InvoicePdfData du template.
   */
  public static fromInvoiceRecord(params: {
    invoiceNumber: string;
    issuedAt: string;
    orderNumber?: string;
    orderDate?: string;
    deliveryNoteNumber?: string;
    transactionReference?: string;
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
    lines: Array<{
      designation: string;
      quantity: number;
      priceHt: string;
      taxRatePct: string;
      currency: string;
    }>;
    totalHt: string;
    totalTax: string;
    totalTtc: string;
    currency: string;
    amountInWords?: string;
    paymentTerms?: string;
    bankInfo?: InvoicePdfBankInfo;
    qrVerificationUrl: string;
    locale: PdfLocale;
  }): InvoicePdfData {
    const lines: InvoicePdfLine[] = params.lines.map((l, i) => {
      const ht = parseFloat(l.priceHt) * l.quantity;
      const tvaRate = parseFloat(l.taxRatePct) / 100;
      const tva = ht * tvaRate;
      return {
        num: i + 1,
        designation: l.designation,
        quantity: l.quantity,
        priceHt: (parseFloat(l.priceHt)).toFixed(2),
        taxRatePct: l.taxRatePct,
        taxAmount: tva.toFixed(2),
        totalTtc: (ht + tva).toFixed(2),
        currency: l.currency,
      };
    });

    const data: InvoicePdfData = {
      invoiceNumber: params.invoiceNumber,
      issuedAt: params.issuedAt,
      locale: params.locale,
      issuer: {
        companyName: params.issuerName,
        tagline: params.issuerTagline,
        address: params.issuerAddress,
        phone: params.issuerPhone,
        email: params.issuerEmail,
        website: params.issuerWebsite,
        nif: params.issuerNif,
        rc: params.issuerRc,
      },
      recipient: {
        companyName: params.recipientName,
        address: params.recipientAddress,
        phone: params.recipientPhone,
        email: params.recipientEmail,
        nif: params.recipientNif,
      },
      orderNumber: params.orderNumber,
      orderDate: params.orderDate,
      deliveryNoteNumber: params.deliveryNoteNumber,
      transactionReference: params.transactionReference,
      lines,
      totalHt: params.totalHt,
      totalTax: params.totalTax,
      totalTtc: params.totalTtc,
      currency: params.currency,
      amountInWords: params.amountInWords,
      paymentTerms: params.paymentTerms,
      bankInfo: params.bankInfo,
      qrVerificationUrl: params.qrVerificationUrl,
    };

    data.contentSeal = InvoicePdfTemplateEngine.computeContentSeal(data);
    return data;
  }
}
