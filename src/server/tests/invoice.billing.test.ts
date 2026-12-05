// ============================================================================
// TRADELINK V6.2 — TESTS DU SERVICE CENTRAL DE FACTURATION
// LOT 14 : 21 tests couvrant le cycle complet de facturation
// ============================================================================

import {
  invoiceCentralService,
  generateInvoiceNumber,
} from '../../services/invoiceCentralService';

const PASS = '✅';
const FAIL = '❌';
let passed = 0;
let failed = 0;

function test(id: string, label: string, fn: () => void) {
  process.stdout.write(`🔹 [${id}] ${label}...\n`);
  try {
    fn();
    process.stdout.write(`  ${PASS} [${id}] ${label}\n`);
    passed++;
  } catch (err) {
    process.stdout.write(`  ${FAIL} [${id}] FAILED: ${(err as Error).message}\n`);
    failed++;
  }
}

function assert(condition: boolean, msg: string) {
  if (!condition) throw new Error(msg);
}

// ============================================================================
process.stdout.write('\n================================================================\n');
process.stdout.write('💳 TRADELINK V6.2 — INVOICE CENTRAL SERVICE TEST SUITE\n');
process.stdout.write('================================================================\n\n');

// Helpers
const baseParams = () => ({
  orderId: `order-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  orderNumber: `CMD-TEST-${Date.now()}`,
  issuerCompanyName: 'TradeLink Global B2B',
  issuerEmail: 'facturation@tradelink.ma',
  recipientCompanyName: 'Acheteur Test SARL',
  recipientUserId: 'user-test-001',
  recipientEmail: 'acheteur@test.ma',
  amountHt: '10000.00',
  taxAmount: '2000.00',
  totalTtc: '12000.00',
  currency: 'MAD',
  jurisdiction: 'MA',
  dueInDays: 30,
});

// ============================================================================
// TEST 1 : Transaction éligible
// ============================================================================
test('INV-01', 'Transaction éligible (paiement CONFIRMED)', () => {
  const params = baseParams();
  const result = invoiceCentralService.checkEligibility({
    orderId: params.orderId,
    paymentStatus: 'CONFIRMED',
    orderStatus: 'PREPARING',
    stripeConfigured: true,
  });
  assert(result.status === 'ELIGIBLE', `Expected ELIGIBLE, got ${result.status}`);
});

// ============================================================================
// TEST 2 : Transaction non éligible — paiement non confirmé
// ============================================================================
test('INV-02', 'Transaction non éligible — paiement PENDING', () => {
  const result = invoiceCentralService.checkEligibility({
    orderId: `order-pending-${Date.now()}`,
    paymentStatus: 'PENDING',
    stripeConfigured: true,
  });
  assert(result.status === 'PAYMENT_NOT_CONFIRMED', `Expected PAYMENT_NOT_CONFIRMED, got ${result.status}`);
});

// ============================================================================
// TEST 3 : Paiement échoué
// ============================================================================
test('INV-03', 'Paiement FAILED — pas de facture', () => {
  const result = invoiceCentralService.checkEligibility({
    orderId: `order-failed-${Date.now()}`,
    paymentStatus: 'FAILED',
    stripeConfigured: true,
  });
  assert(result.status === 'PAYMENT_FAILED', `Expected PAYMENT_FAILED, got ${result.status}`);
});

// ============================================================================
// TEST 4 : Transaction annulée
// ============================================================================
test('INV-04', 'Commande CANCELLED — pas de facture', () => {
  const result = invoiceCentralService.checkEligibility({
    orderId: `order-cancelled-${Date.now()}`,
    paymentStatus: 'CONFIRMED',
    orderStatus: 'CANCELLED',
    stripeConfigured: true,
  });
  assert(result.status === 'ORDER_CANCELLED', `Expected ORDER_CANCELLED, got ${result.status}`);
});

// ============================================================================
// TEST 5 : Blocage externe Stripe non configuré
// ============================================================================
test('INV-05', 'Stripe non configuré — STRIPE_PENDING documenté', () => {
  const result = invoiceCentralService.checkEligibility({
    orderId: `order-no-stripe-${Date.now()}`,
    paymentStatus: 'CONFIRMED',
    stripeConfigured: false,
  });
  assert(result.status === 'STRIPE_PENDING', `Expected STRIPE_PENDING, got ${result.status}`);
  assert(result.reason.includes('BLOCAGE EXTERNE'), `Expected BLOCAGE EXTERNE in reason`);
});

// ============================================================================
// TEST 6 : Remboursement
// ============================================================================
test('INV-06', 'Paiement REFUNDED — facture avoir requise', () => {
  const result = invoiceCentralService.checkEligibility({
    orderId: `order-refunded-${Date.now()}`,
    paymentStatus: 'REFUNDED',
    stripeConfigured: true,
  });
  assert(result.status === 'REFUNDED', `Expected REFUNDED, got ${result.status}`);
});

// ============================================================================
// TEST 7 : Génération de facture
// ============================================================================
test('INV-07', 'Émission de facture après paiement confirmé', () => {
  const params = baseParams();
  const invoice = invoiceCentralService.issueInvoice(params);
  assert(Boolean(invoice.id), 'Invoice must have an id');
  assert(Boolean(invoice.invoiceNumber), 'Invoice must have a number');
  assert(invoice.invoiceNumber.startsWith('FAC-MA-'), `Expected FAC-MA- prefix, got ${invoice.invoiceNumber}`);
  assert(invoice.status === 'ISSUED', `Expected ISSUED, got ${invoice.status}`);
  assert(invoice.currency === 'MAD', `Expected MAD, got ${invoice.currency}`);
  assert(Boolean(invoice.qrVerificationToken), 'Invoice must have a QR token');
  assert(invoice.qrVerificationToken.length >= 32, 'QR token must be at least 32 chars');
});

// ============================================================================
// TEST 8 : Numérotation unique
// ============================================================================
test('INV-08', 'Numérotation séquentielle unique', () => {
  const n1 = generateInvoiceNumber('MA');
  const n2 = generateInvoiceNumber('MA');
  const n3 = generateInvoiceNumber('FR_UE');
  assert(n1 !== n2, 'Two consecutive numbers must differ');
  assert(n3.startsWith('FAC-FR_UE-'), `Expected FAC-FR_UE- prefix, got ${n3}`);
  // Vérifier séquentialité
  const seq1 = parseInt(n1.split('-').pop()!, 10);
  const seq2 = parseInt(n2.split('-').pop()!, 10);
  assert(seq2 === seq1 + 1, `Expected seq to increment by 1: ${seq1} -> ${seq2}`);
});

// ============================================================================
// TEST 9 : Idempotence — double requête
// ============================================================================
test('INV-09', 'Idempotence — double émission même commande', () => {
  const params = baseParams();
  const inv1 = invoiceCentralService.issueInvoice(params);

  // Vérifier l'éligibilité — doit indiquer ALREADY_ISSUED
  const check = invoiceCentralService.checkEligibility({
    orderId: params.orderId,
    paymentStatus: 'CONFIRMED',
    stripeConfigured: true,
  });
  assert(check.status === 'ALREADY_ISSUED', `Expected ALREADY_ISSUED, got ${check.status}`);
  assert(check.existingInvoiceId === inv1.id, 'Must return the existing invoice id');

  // Deuxième appel issueInvoice — doit retourner l'existante
  const inv2 = invoiceCentralService.issueInvoice(params);
  assert(inv1.id === inv2.id, `Idempotence: same invoice must be returned. Got ${inv1.id} vs ${inv2.id}`);
  assert(inv1.invoiceNumber === inv2.invoiceNumber, 'Same invoice number on idempotent call');
});

// ============================================================================
// TEST 10 : Génération PDF
// ============================================================================
test('INV-10', 'Génération PDF %PDF-1.4 avec empreinte SHA-256', () => {
  const params = baseParams();
  const invoice = invoiceCentralService.issueInvoice(params);
  const { pdfBuffer, sha256, filename } = invoiceCentralService.generateInvoicePdf(invoice.id, 'fr');
  assert(pdfBuffer.length > 100, 'PDF buffer must not be empty');
  assert(pdfBuffer.toString('utf8', 0, 7) === '%PDF-1.', `PDF must start with %PDF-1., got ${pdfBuffer.toString('utf8', 0, 7)}`);
  assert(sha256.length === 64, `SHA-256 must be 64 hex chars, got ${sha256.length}`);
  assert(filename.endsWith('.pdf'), `Filename must end with .pdf, got ${filename}`);
  assert(filename.includes(invoice.invoiceNumber), `Filename must contain invoice number`);
});

// ============================================================================
// TEST 11 : Vérification QR Code — VALID
// ============================================================================
test('INV-11', 'Vérification QR — facture VALID', () => {
  const params = baseParams();
  const invoice = invoiceCentralService.issueInvoice(params);
  const result = invoiceCentralService.verifyInvoiceByQrToken(invoice.qrVerificationToken);
  assert(result.state === 'VALID', `Expected VALID, got ${result.state}`);
  assert(result.invoiceNumber === invoice.invoiceNumber, 'Must return invoice number');
  assert(result.issuerName === invoice.issuerCompanyName, 'Must return issuer name');
  assert(Boolean(result.issuedAt), 'Must return issuedAt');
});

// ============================================================================
// TEST 12 : Vérification QR — Token invalide
// ============================================================================
test('INV-12', 'Vérification QR — token invalide', () => {
  const result = invoiceCentralService.verifyInvoiceByQrToken('invalid-token-xyz');
  assert(result.state === 'NOT_FOUND' || result.state === 'TOKEN_INVALID', `Expected NOT_FOUND or TOKEN_INVALID, got ${result.state}`);
});

// ============================================================================
// TEST 13 : Annulation de facture
// ============================================================================
test('INV-13', 'Annulation de facture', () => {
  const params = baseParams();
  const invoice = invoiceCentralService.issueInvoice(params);
  const cancelled = invoiceCentralService.cancelInvoice(invoice.id, 'Erreur de commande');
  assert(cancelled.status === 'CANCELLED', `Expected CANCELLED, got ${cancelled.status}`);

  // QR doit indiquer CANCELLED
  const qr = invoiceCentralService.verifyInvoiceByQrToken(invoice.qrVerificationToken);
  assert(qr.state === 'CANCELLED', `QR should show CANCELLED, got ${qr.state}`);
});

// ============================================================================
// TEST 14 : Vérification QR — facture CANCELLED
// ============================================================================
test('INV-14', 'Vérification QR — facture annulée', () => {
  const params = baseParams();
  const invoice = invoiceCentralService.issueInvoice(params);
  invoiceCentralService.cancelInvoice(invoice.id, 'Test annulation');
  const result = invoiceCentralService.verifyInvoiceByQrToken(invoice.qrVerificationToken);
  assert(result.state === 'CANCELLED', `Expected CANCELLED, got ${result.state}`);
});

// ============================================================================
// TEST 15 : Remplacement de facture
// ============================================================================
test('INV-15', 'Remplacement de facture — REPLACED', () => {
  const params = baseParams();
  const original = invoiceCentralService.issueInvoice(params);
  const newParams = { ...baseParams(), orderId: `order-replacement-${Date.now()}` };
  const { original: updated, replacement } = invoiceCentralService.replaceInvoice(original.id, newParams);

  assert(updated.status === 'REPLACED', `Original should be REPLACED, got ${updated.status}`);
  assert(updated.replacedByInvoiceId === replacement.id, 'replacedByInvoiceId must point to new invoice');
  assert(replacement.status === 'ISSUED', `Replacement should be ISSUED, got ${replacement.status}`);

  const qr = invoiceCentralService.verifyInvoiceByQrToken(original.qrVerificationToken);
  assert(qr.state === 'REPLACED', `QR should show REPLACED, got ${qr.state}`);
});

// ============================================================================
// TEST 16 : Intégrité SHA-256
// ============================================================================
test('INV-16', 'Vérification intégrité SHA-256 du PDF', () => {
  const params = baseParams();
  const invoice = invoiceCentralService.issueInvoice(params);

  // Générer le PDF une première fois
  invoiceCentralService.generateInvoicePdf(invoice.id, 'fr');

  // Vérifier l'intégrité
  const result = invoiceCentralService.verifyPdfIntegrity(invoice.id, 'fr');
  assert(result.isValid, 'PDF integrity check must pass');
  assert(Boolean(result.storedSha256), 'Must have stored SHA-256');
  assert(result.storedSha256 === result.computedSha256, 'Stored and computed SHA-256 must match');
});

// ============================================================================
// TEST 17 : PDF locale FR
// ============================================================================
test('INV-17', 'PDF en français — titre FACTURE', () => {
  const params = baseParams();
  const invoice = invoiceCentralService.issueInvoice(params);
  const { pdfBuffer } = invoiceCentralService.generateInvoicePdf(invoice.id, 'fr');
  const content = pdfBuffer.toString('utf8');
  assert(content.includes('FACTURE') || content.includes('facture'), 'FR PDF must contain "FACTURE"');
  assert(content.includes(invoice.invoiceNumber), 'PDF must contain invoice number');
  assert(content.includes('TRADELINK') || content.includes('TradeLink'), 'PDF must contain brand name');
});

// ============================================================================
// TEST 18 : PDF locale EN
// ============================================================================
test('INV-18', 'PDF en anglais — titre INVOICE', () => {
  const params = baseParams();
  const invoice = invoiceCentralService.issueInvoice(params);
  const { pdfBuffer } = invoiceCentralService.generateInvoicePdf(invoice.id, 'en');
  const content = pdfBuffer.toString('utf8');
  assert(content.includes('INVOICE') || content.includes('Invoice'), 'EN PDF must contain "INVOICE"');
  assert(content.includes('12,000 MAD'), 'EN PDF must use English number grouping');
});

// ============================================================================
// TEST 19 : Libellés arabes et format numérique de la locale AR
// ============================================================================
test('INV-19', 'PDF en arabe — libellés arabes et format numérique', () => {
  const params = baseParams();
  const invoice = invoiceCentralService.issueInvoice(params);
  const { pdfBuffer } = invoiceCentralService.generateInvoicePdf(invoice.id, 'ar');
  const content = pdfBuffer.toString('utf8');
  assert(content.includes('فاتورة تجارية'), 'AR PDF must contain its Arabic invoice title');
  assert(content.includes('المجموع الكلي'), 'AR PDF must contain its Arabic total label');
  assert(content.includes('12.000 MAD'), 'AR PDF must use Arabic-locale number grouping');
});

// ============================================================================
// TEST 20 : Isolation entre organisations
// ============================================================================
test('INV-20', 'Isolation — destinataire ne voit que ses factures', () => {
  const paramsA = { ...baseParams(), recipientUserId: 'user-org-A' };
  const paramsB = { ...baseParams(), recipientUserId: 'user-org-B' };
  invoiceCentralService.issueInvoice(paramsA);
  invoiceCentralService.issueInvoice(paramsB);

  const invoicesA = invoiceCentralService.getInvoicesByRecipient('user-org-A');
  const invoicesB = invoiceCentralService.getInvoicesByRecipient('user-org-B');

  const aIds = new Set(invoicesA.map((i) => i.id));
  const bIds = new Set(invoicesB.map((i) => i.id));
  const overlap = [...aIds].filter((id) => bIds.has(id));

  assert(overlap.length === 0, `No overlap expected between org A and org B invoices, found ${overlap.length}`);
  assert(invoicesA.length >= 1, 'Org A should have at least 1 invoice');
  assert(invoicesB.length >= 1, 'Org B should have at least 1 invoice');
});

// ============================================================================
// TEST 21 : Éligibilité ALREADY_ISSUED après émission
// ============================================================================
test('INV-21', 'Cycle complet — éligibilité, émission, vérification, intégrité', () => {
  const params = baseParams();

  // 1. Check éligibilité
  const eligibility = invoiceCentralService.checkEligibility({
    orderId: params.orderId,
    paymentStatus: 'CONFIRMED',
    orderStatus: 'PREPARING',
    stripeConfigured: true,
  });
  assert(eligibility.status === 'ELIGIBLE', `Step 1 failed: ${eligibility.status}`);

  // 2. Émettre la facture
  const invoice = invoiceCentralService.issueInvoice(params);
  assert(invoice.status === 'ISSUED', `Step 2 failed: ${invoice.status}`);

  // 3. Générer le PDF
  const { sha256 } = invoiceCentralService.generateInvoicePdf(invoice.id, 'fr');
  assert(sha256.length === 64, `Step 3 failed: bad SHA-256 length`);

  // 4. Vérifier QR
  const qr = invoiceCentralService.verifyInvoiceByQrToken(invoice.qrVerificationToken);
  assert(qr.state === 'VALID', `Step 4 failed: ${qr.state}`);

  // 5. Vérifier intégrité
  const integrity = invoiceCentralService.verifyPdfIntegrity(invoice.id, 'fr');
  assert(integrity.isValid, 'Step 5 failed: integrity check');

  // 6. Re-check éligibilité → ALREADY_ISSUED
  const recheck = invoiceCentralService.checkEligibility({
    orderId: params.orderId,
    paymentStatus: 'CONFIRMED',
    stripeConfigured: true,
  });
  assert(recheck.status === 'ALREADY_ISSUED', `Step 6 failed: ${recheck.status}`);
  assert(recheck.existingInvoiceId === invoice.id, 'Step 6: must reference existing invoice');
});

// ============================================================================
// TEST 22 : Totaux recalculés depuis les lignes détaillées
// ============================================================================
test('INV-22', 'Les totaux de facture sont recalculés depuis les lignes', () => {
  const params = {
    ...baseParams(),
    amountHt: '1.00',
    taxAmount: '0.00',
    totalTtc: '1.00',
    lines: [
      { designation: 'Produit A', quantity: 2, priceHt: '10.25', taxRatePct: '20' },
      { designation: 'Produit B', quantity: 1, priceHt: '5.00', taxRatePct: '0' },
    ],
  };
  const invoice = invoiceCentralService.issueInvoice(params);
  assert(invoice.amountHt === '25.5000', `Expected subtotal 25.5000, got ${invoice.amountHt}`);
  assert(invoice.taxAmount === '4.1000', `Expected tax 4.1000, got ${invoice.taxAmount}`);
  assert(invoice.totalTtc === '29.6000', `Expected total 29.6000, got ${invoice.totalTtc}`);
  assert(invoice.lines?.[0].totalTtc === '24.6000', 'First line total must include its tax');
});

// ============================================================================
// TEST 23 : Rejet des quantités non positives
// ============================================================================
test('INV-23', 'Une quantité de ligne non positive est rejetée', () => {
  const params = {
    ...baseParams(),
    lines: [{ designation: 'Produit invalide', quantity: 0, priceHt: '10.00', taxRatePct: '20' }],
  };
  let rejected = false;
  try {
    invoiceCentralService.issueInvoice(params);
  } catch (error) {
    rejected = (error as Error).message.startsWith('INVALID_INVOICE_LINE:');
  }
  assert(rejected, 'An invalid invoice line must not be issued');
});

// ============================================================================
// TEST 24 : Les champs absents ne sont pas inventés dans le PDF
// ============================================================================
test('INV-24', 'Les informations absentes restent absentes du PDF', () => {
  const params = {
    ...baseParams(),
    issuerEmail: undefined,
    lines: undefined,
    paymentTerms: undefined,
  };
  const invoice = invoiceCentralService.issueInvoice(params);
  const { pdfBuffer } = invoiceCentralService.generateInvoicePdf(invoice.id, 'fr');
  const content = pdfBuffer.toString('utf8');

  for (const inventedValue of [
    'Boulevard du Mono',
    '+228 22 123 456',
    'contact@tradelink-saas.com',
    'virement bancaire',
  ]) {
    assert(!content.includes(inventedValue), `PDF must not invent "${inventedValue}"`);
  }
});

// ============================================================================
// TEST 25 : La vérification publique identifie la facture sans exposer de montants
// ============================================================================
test('INV-25', 'La vérification publique expose les références, pas les données financières', () => {
  const paymentReference = 'PAY-PUBLIC-REFERENCE-001';
  const invoice = invoiceCentralService.issueInvoice({
    ...baseParams(),
    paymentReference,
  });
  const result = invoiceCentralService.verifyInvoiceByQrToken(invoice.qrVerificationToken);

  assert(result.state === 'VALID', `Expected VALID, got ${result.state}`);
  assert(result.invoiceNumber === invoice.invoiceNumber, 'Must identify the invoice');
  assert(result.orderNumber === invoice.orderNumber, 'Must identify the related order');
  assert(result.transactionRef === paymentReference, 'Must identify the related transaction');
  assert(!('recipientName' in result), 'Public verification must not expose recipient identity');
  assert(!('totalTtc' in result), 'Public verification must not expose invoice amount');
  assert(!('currency' in result), 'Public verification must not expose invoice currency');
});

// ============================================================================
// RÉSULTATS
// ============================================================================
process.stdout.write('\n================================================================\n');
if (failed === 0) {
  process.stdout.write(`🎉 TOUS LES TESTS FACTURATIONS (${passed}/${passed + failed}) ONT RÉUSSI !\n`);
  process.stdout.write('Cycle complet : éligibilité → émission → PDF → QR → intégrité → idempotence\n');
} else {
  process.stdout.write(`⚠️  ${passed} réussis, ${failed} échoués.\n`);
}
process.stdout.write('================================================================\n\n');
process.exit(failed > 0 ? 1 : 0);
