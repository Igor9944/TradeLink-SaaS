import crypto from 'node:crypto';

export const EICAR_TEST_SIGNATURE =
  'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';

export const XSS_VECTORS: readonly string[] = [
  '<script>alert(1)</script>',
  '<img src="x" onerror="alert(1)">',
  'javascript:alert(document.cookie)',
  '"><svg onload=alert(1)>',
];

export const SQLI_VECTORS: readonly string[] = [
  "' OR '1'='1",
  "'; DROP TABLE users; --",
  '" UNION SELECT NULL, NULL --',
  "admin'--",
];

export function uniqueId(prefix = 'e2e'): string {
  const suffix = crypto.randomBytes(4).toString('hex');
  return `${prefix}-${Date.now().toString(36)}-${suffix}`;
}

export function uniqueEmail(prefix = 'e2e-user'): string {
  return `${uniqueId(prefix).toLowerCase()}@tradelink-e2e.test`;
}

export function uniqueCompanyName(prefix = 'TradeLink E2E Corp'): string {
  return `${prefix} ${uniqueId('org')}`;
}

export function createMinimalPdfBuffer(label = 'TradeLink E2E Document'): Buffer {
  const sanitizedLabel = label.replace(/[()\\]/g, '');
  const streamContent = `BT /F1 12 Tf 72 720 Td (${sanitizedLabel}) Tj ET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

export function createMinimalPngBuffer(): Buffer {
  // Valid 1x1 RGBA PNG binary
  return Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360606060000000050001a5f645400000000049454e44ae426082',
    'hex'
  );
}

export function createOversizedBuffer(sizeBytes: number): Buffer {
  const buf = Buffer.alloc(sizeBytes, 0x41);
  // Prepend valid PDF header so size limit is tested rather than magic-byte rejection
  const prefix = Buffer.from('%PDF-1.4\n', 'utf8');
  if (sizeBytes >= prefix.length) {
    prefix.copy(buf, 0);
  }
  return buf;
}
