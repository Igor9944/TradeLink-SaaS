-- TradeLink SaaS V6.2 — Additive Multi-Tenant Organization Migration & Gemini Default
-- Idempotent PostgreSQL 16 DDL (safe for both Prisma migrate & PGlite embedded bootstrap)

-- 1. Create Organization table
CREATE TABLE IF NOT EXISTS "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'BUYER',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "country" TEXT NOT NULL DEFAULT 'MA',
    "taxId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "Organization_slug_key" ON "Organization"("slug");
CREATE INDEX IF NOT EXISTS "Organization_type_status_idx" ON "Organization"("type", "status");

-- 2. Add nullable organizationId (and counterpart org columns + DocumentIDP.sha256Hash) to tenant-scoped tables
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "UserRole" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Session" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "RefreshToken" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "MFAConfiguration" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "LoginAttempt" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Device" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "KYC" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "KYCDecisionHistory" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "KYCReminderLog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "KYCDocument" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Supplier" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Carrier" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "StockMovement" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "supplierOrganizationId" TEXT;
ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Quote" ADD COLUMN IF NOT EXISTS "supplierOrganizationId" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "supplierOrganizationId" TEXT;
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Shipment" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Shipment" ADD COLUMN IF NOT EXISTS "carrierOrganizationId" TEXT;
ALTER TABLE "Incident" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Document" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Notification" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "AuditLog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Setting" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "DocumentIDP" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "DocumentIDP" ADD COLUMN IF NOT EXISTS "sha256Hash" TEXT;
ALTER TABLE "VoiceInteraction" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "AIConversation" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "ImportJob" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "ExportJob" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Backup" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "CalculationPeriod" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Room" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "ChartOfAccount" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "FiscalPeriod" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "AccountingJournal" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "AccountingEntry" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Reconciliation" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "WorkflowTransitionLog" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "DualApprovalRequest" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "UserLanguagePreference" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "TranslationJob" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;
ALTER TABLE "TranslationGlossary" ADD COLUMN IF NOT EXISTS "organizationId" TEXT;

-- 3. Update Product SKU uniqueness from global to per-organization (multi-tenant)
DROP INDEX IF EXISTS "Product_sku_key";
CREATE UNIQUE INDEX IF NOT EXISTS "Product_organizationId_sku_key" ON "Product"("organizationId", "sku");
CREATE INDEX IF NOT EXISTS "Product_organizationId_sku_idx" ON "Product"("organizationId", "sku");

-- 4. Update AIConversation default provider to GOOGLE_GEMINI
ALTER TABLE "AIConversation" ALTER COLUMN "provider" SET DEFAULT 'GOOGLE_GEMINI';
UPDATE "AIConversation" SET "provider" = 'GOOGLE_GEMINI' WHERE "provider" = 'OPENAI';

-- 5. Create organizationId indexes
CREATE INDEX IF NOT EXISTS "User_organizationId_idx" ON "User"("organizationId");
CREATE INDEX IF NOT EXISTS "UserRole_organizationId_idx" ON "UserRole"("organizationId");
CREATE INDEX IF NOT EXISTS "Session_organizationId_idx" ON "Session"("organizationId");
CREATE INDEX IF NOT EXISTS "RefreshToken_organizationId_idx" ON "RefreshToken"("organizationId");
CREATE INDEX IF NOT EXISTS "MFAConfiguration_organizationId_idx" ON "MFAConfiguration"("organizationId");
CREATE INDEX IF NOT EXISTS "LoginAttempt_organizationId_idx" ON "LoginAttempt"("organizationId");
CREATE INDEX IF NOT EXISTS "Device_organizationId_idx" ON "Device"("organizationId");
CREATE INDEX IF NOT EXISTS "KYC_organizationId_idx" ON "KYC"("organizationId");
CREATE INDEX IF NOT EXISTS "KYCDecisionHistory_organizationId_idx" ON "KYCDecisionHistory"("organizationId");
CREATE INDEX IF NOT EXISTS "KYCReminderLog_organizationId_idx" ON "KYCReminderLog"("organizationId");
CREATE INDEX IF NOT EXISTS "KYCDocument_organizationId_idx" ON "KYCDocument"("organizationId");
CREATE INDEX IF NOT EXISTS "Client_organizationId_idx" ON "Client"("organizationId");
CREATE INDEX IF NOT EXISTS "Supplier_organizationId_idx" ON "Supplier"("organizationId");
CREATE INDEX IF NOT EXISTS "Carrier_organizationId_idx" ON "Carrier"("organizationId");
CREATE INDEX IF NOT EXISTS "Product_organizationId_idx" ON "Product"("organizationId");
CREATE INDEX IF NOT EXISTS "StockMovement_organizationId_idx" ON "StockMovement"("organizationId");
CREATE INDEX IF NOT EXISTS "Order_organizationId_idx" ON "Order"("organizationId");
CREATE INDEX IF NOT EXISTS "Order_supplierOrganizationId_idx" ON "Order"("supplierOrganizationId");
CREATE INDEX IF NOT EXISTS "Quote_organizationId_idx" ON "Quote"("organizationId");
CREATE INDEX IF NOT EXISTS "Quote_supplierOrganizationId_idx" ON "Quote"("supplierOrganizationId");
CREATE INDEX IF NOT EXISTS "Invoice_organizationId_idx" ON "Invoice"("organizationId");
CREATE INDEX IF NOT EXISTS "Invoice_supplierOrganizationId_idx" ON "Invoice"("supplierOrganizationId");
CREATE INDEX IF NOT EXISTS "Payment_organizationId_idx" ON "Payment"("organizationId");
CREATE INDEX IF NOT EXISTS "Shipment_organizationId_idx" ON "Shipment"("organizationId");
CREATE INDEX IF NOT EXISTS "Shipment_carrierOrganizationId_idx" ON "Shipment"("carrierOrganizationId");
CREATE INDEX IF NOT EXISTS "Incident_organizationId_idx" ON "Incident"("organizationId");
CREATE INDEX IF NOT EXISTS "Document_organizationId_idx" ON "Document"("organizationId");
CREATE INDEX IF NOT EXISTS "Notification_organizationId_idx" ON "Notification"("organizationId");
CREATE INDEX IF NOT EXISTS "AuditLog_organizationId_idx" ON "AuditLog"("organizationId");
CREATE INDEX IF NOT EXISTS "Setting_organizationId_idx" ON "Setting"("organizationId");
CREATE INDEX IF NOT EXISTS "DocumentIDP_organizationId_idx" ON "DocumentIDP"("organizationId");
CREATE INDEX IF NOT EXISTS "DocumentIDP_organizationId_sha256Hash_idx" ON "DocumentIDP"("organizationId", "sha256Hash");
CREATE INDEX IF NOT EXISTS "VoiceInteraction_organizationId_idx" ON "VoiceInteraction"("organizationId");
CREATE INDEX IF NOT EXISTS "AIConversation_organizationId_idx" ON "AIConversation"("organizationId");
CREATE INDEX IF NOT EXISTS "ImportJob_organizationId_idx" ON "ImportJob"("organizationId");
CREATE INDEX IF NOT EXISTS "ExportJob_organizationId_idx" ON "ExportJob"("organizationId");
CREATE INDEX IF NOT EXISTS "Backup_organizationId_idx" ON "Backup"("organizationId");
CREATE INDEX IF NOT EXISTS "CalculationPeriod_organizationId_idx" ON "CalculationPeriod"("organizationId");
CREATE INDEX IF NOT EXISTS "Room_organizationId_idx" ON "Room"("organizationId");
CREATE INDEX IF NOT EXISTS "ChartOfAccount_organizationId_idx" ON "ChartOfAccount"("organizationId");
CREATE INDEX IF NOT EXISTS "FiscalPeriod_organizationId_idx" ON "FiscalPeriod"("organizationId");
CREATE INDEX IF NOT EXISTS "AccountingJournal_organizationId_idx" ON "AccountingJournal"("organizationId");
CREATE INDEX IF NOT EXISTS "AccountingEntry_organizationId_idx" ON "AccountingEntry"("organizationId");
CREATE INDEX IF NOT EXISTS "Reconciliation_organizationId_idx" ON "Reconciliation"("organizationId");
CREATE INDEX IF NOT EXISTS "Ticket_organizationId_idx" ON "Ticket"("organizationId");
CREATE INDEX IF NOT EXISTS "WorkflowTransitionLog_organizationId_idx" ON "WorkflowTransitionLog"("organizationId");
CREATE INDEX IF NOT EXISTS "DualApprovalRequest_organizationId_idx" ON "DualApprovalRequest"("organizationId");
CREATE INDEX IF NOT EXISTS "UserLanguagePreference_organizationId_idx" ON "UserLanguagePreference"("organizationId");
CREATE INDEX IF NOT EXISTS "TranslationJob_organizationId_idx" ON "TranslationJob"("organizationId");
CREATE INDEX IF NOT EXISTS "TranslationGlossary_organizationId_idx" ON "TranslationGlossary"("organizationId");

-- 6. Seed default organizations matching CompanyB2BRecord IDs (idempotent)
INSERT INTO "Organization" ("id", "name", "slug", "type", "status", "country", "createdAt", "updatedAt")
VALUES
    ('org-tradelink-hq', 'TradeLink Platform HQ', 'tradelink-hq', 'PLATFORM', 'ACTIVE', 'MA', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('comp-atlas-01', 'Atlas Import Export SARL', 'atlas-import-export', 'BUYER', 'ACTIVE', 'MA', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('comp-eurotech-01', 'EuroTech Industries GmbH', 'eurotech-industries', 'SUPPLIER', 'ACTIVE', 'DE', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('comp-logis-01', 'TransMed Cargo Logistics', 'transmed-cargo', 'CARRIER', 'ACTIVE', 'FR', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO NOTHING;

-- 7. Add foreign key constraints idempotently
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'User_organizationId_fkey') THEN
        ALTER TABLE "User" ADD CONSTRAINT "User_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UserRole_organizationId_fkey') THEN
        ALTER TABLE "UserRole" ADD CONSTRAINT "UserRole_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Session_organizationId_fkey') THEN
        ALTER TABLE "Session" ADD CONSTRAINT "Session_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'RefreshToken_organizationId_fkey') THEN
        ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'MFAConfiguration_organizationId_fkey') THEN
        ALTER TABLE "MFAConfiguration" ADD CONSTRAINT "MFAConfiguration_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'LoginAttempt_organizationId_fkey') THEN
        ALTER TABLE "LoginAttempt" ADD CONSTRAINT "LoginAttempt_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Device_organizationId_fkey') THEN
        ALTER TABLE "Device" ADD CONSTRAINT "Device_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'KYC_organizationId_fkey') THEN
        ALTER TABLE "KYC" ADD CONSTRAINT "KYC_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'KYCDecisionHistory_organizationId_fkey') THEN
        ALTER TABLE "KYCDecisionHistory" ADD CONSTRAINT "KYCDecisionHistory_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'KYCReminderLog_organizationId_fkey') THEN
        ALTER TABLE "KYCReminderLog" ADD CONSTRAINT "KYCReminderLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'KYCDocument_organizationId_fkey') THEN
        ALTER TABLE "KYCDocument" ADD CONSTRAINT "KYCDocument_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Client_organizationId_fkey') THEN
        ALTER TABLE "Client" ADD CONSTRAINT "Client_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Supplier_organizationId_fkey') THEN
        ALTER TABLE "Supplier" ADD CONSTRAINT "Supplier_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Carrier_organizationId_fkey') THEN
        ALTER TABLE "Carrier" ADD CONSTRAINT "Carrier_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Product_organizationId_fkey') THEN
        ALTER TABLE "Product" ADD CONSTRAINT "Product_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'StockMovement_organizationId_fkey') THEN
        ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Order_organizationId_fkey') THEN
        ALTER TABLE "Order" ADD CONSTRAINT "Order_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Order_supplierOrganizationId_fkey') THEN
        ALTER TABLE "Order" ADD CONSTRAINT "Order_supplierOrganizationId_fkey" FOREIGN KEY ("supplierOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Quote_organizationId_fkey') THEN
        ALTER TABLE "Quote" ADD CONSTRAINT "Quote_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Quote_supplierOrganizationId_fkey') THEN
        ALTER TABLE "Quote" ADD CONSTRAINT "Quote_supplierOrganizationId_fkey" FOREIGN KEY ("supplierOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Invoice_organizationId_fkey') THEN
        ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Invoice_supplierOrganizationId_fkey') THEN
        ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_supplierOrganizationId_fkey" FOREIGN KEY ("supplierOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Payment_organizationId_fkey') THEN
        ALTER TABLE "Payment" ADD CONSTRAINT "Payment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Shipment_organizationId_fkey') THEN
        ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Shipment_carrierOrganizationId_fkey') THEN
        ALTER TABLE "Shipment" ADD CONSTRAINT "Shipment_carrierOrganizationId_fkey" FOREIGN KEY ("carrierOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Incident_organizationId_fkey') THEN
        ALTER TABLE "Incident" ADD CONSTRAINT "Incident_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Document_organizationId_fkey') THEN
        ALTER TABLE "Document" ADD CONSTRAINT "Document_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Notification_organizationId_fkey') THEN
        ALTER TABLE "Notification" ADD CONSTRAINT "Notification_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AuditLog_organizationId_fkey') THEN
        ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Setting_organizationId_fkey') THEN
        ALTER TABLE "Setting" ADD CONSTRAINT "Setting_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DocumentIDP_organizationId_fkey') THEN
        ALTER TABLE "DocumentIDP" ADD CONSTRAINT "DocumentIDP_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'VoiceInteraction_organizationId_fkey') THEN
        ALTER TABLE "VoiceInteraction" ADD CONSTRAINT "VoiceInteraction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AIConversation_organizationId_fkey') THEN
        ALTER TABLE "AIConversation" ADD CONSTRAINT "AIConversation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ImportJob_organizationId_fkey') THEN
        ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ExportJob_organizationId_fkey') THEN
        ALTER TABLE "ExportJob" ADD CONSTRAINT "ExportJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Backup_organizationId_fkey') THEN
        ALTER TABLE "Backup" ADD CONSTRAINT "Backup_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CalculationPeriod_organizationId_fkey') THEN
        ALTER TABLE "CalculationPeriod" ADD CONSTRAINT "CalculationPeriod_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Room_organizationId_fkey') THEN
        ALTER TABLE "Room" ADD CONSTRAINT "Room_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ChartOfAccount_organizationId_fkey') THEN
        ALTER TABLE "ChartOfAccount" ADD CONSTRAINT "ChartOfAccount_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'FiscalPeriod_organizationId_fkey') THEN
        ALTER TABLE "FiscalPeriod" ADD CONSTRAINT "FiscalPeriod_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AccountingJournal_organizationId_fkey') THEN
        ALTER TABLE "AccountingJournal" ADD CONSTRAINT "AccountingJournal_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'AccountingEntry_organizationId_fkey') THEN
        ALTER TABLE "AccountingEntry" ADD CONSTRAINT "AccountingEntry_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Reconciliation_organizationId_fkey') THEN
        ALTER TABLE "Reconciliation" ADD CONSTRAINT "Reconciliation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'Ticket_organizationId_fkey') THEN
        ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WorkflowTransitionLog_organizationId_fkey') THEN
        ALTER TABLE "WorkflowTransitionLog" ADD CONSTRAINT "WorkflowTransitionLog_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'DualApprovalRequest_organizationId_fkey') THEN
        ALTER TABLE "DualApprovalRequest" ADD CONSTRAINT "DualApprovalRequest_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'UserLanguagePreference_organizationId_fkey') THEN
        ALTER TABLE "UserLanguagePreference" ADD CONSTRAINT "UserLanguagePreference_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TranslationJob_organizationId_fkey') THEN
        ALTER TABLE "TranslationJob" ADD CONSTRAINT "TranslationJob_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'TranslationGlossary_organizationId_fkey') THEN
        ALTER TABLE "TranslationGlossary" ADD CONSTRAINT "TranslationGlossary_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;
    END IF;
END $$;
