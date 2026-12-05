CREATE TABLE IF NOT EXISTS "InvoiceCentralRecord" (
  "id" TEXT NOT NULL,
  "invoiceNumber" TEXT NOT NULL,
  "orderId" TEXT,
  "status" TEXT NOT NULL,
  "qrToken" TEXT NOT NULL,
  "issuedAt" TIMESTAMP(3) NOT NULL,
  "dueAt" TIMESTAMP(3),
  "pdfSha256" TEXT,
  "pdfObjectKey" TEXT,
  "payload" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "InvoiceCentralRecord_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InvoiceCentralRecord_invoiceNumber_key"
  ON "InvoiceCentralRecord"("invoiceNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "InvoiceCentralRecord_qrToken_key"
  ON "InvoiceCentralRecord"("qrToken");
CREATE INDEX IF NOT EXISTS "InvoiceCentralRecord_orderId_idx"
  ON "InvoiceCentralRecord"("orderId");
CREATE INDEX IF NOT EXISTS "InvoiceCentralRecord_status_issuedAt_idx"
  ON "InvoiceCentralRecord"("status", "issuedAt");
